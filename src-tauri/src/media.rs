// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The `kern-media` scheme: the audio and video inside a deck, served to the
//! show's window from memory, a range at a time. Nothing is written to disk
//! and nothing outside the deck can be asked for.

use kernkraft_tauri::KernkraftExt;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Runtime};

use crate::show::SHOW;

pub const SCHEME: &str = "kern-media";

/// The most bytes one answer carries, so that a long clip is not copied whole.
const CHUNK: u64 = 2 * 1024 * 1024;

/// The bytes `header` asks for of a clip of `size` bytes, as first and last;
/// none where it asks for no byte the clip has.
pub fn range(header: &str, size: u64) -> Option<(u64, u64)> {
    let (first, last) = header.strip_prefix("bytes=")?.split_once('-')?;
    let end = size.checked_sub(1)?;
    let (first, last) = if first.is_empty() {
        // The last so many bytes.
        (size.saturating_sub(last.parse().ok()?), end)
    } else {
        let last = if last.is_empty() {
            end
        } else {
            last.parse().ok()?
        };
        (first.parse().ok()?, last.min(end))
    };
    (first <= last).then_some((first, last.min(first + CHUNK - 1)))
}

fn refused(status: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = status;
    response
}

/// Answers a request of window `label` for `/<handle>/<slide>/<shape>`.
pub fn respond<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    request: &Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    if label != SHOW {
        return refused(StatusCode::FORBIDDEN);
    }
    let mut parts = request.uri().path().trim_start_matches('/').split('/');
    let (Some(Ok(handle)), Some(Ok(slide)), Some(Ok(shape))) = (
        parts.next().map(str::parse::<i64>),
        parts.next().map(str::parse::<u32>),
        parts.next().map(str::parse::<u32>),
    ) else {
        return refused(StatusCode::BAD_REQUEST);
    };
    let Ok(clips) = app.kernkraft().slides_media(handle, slide) else {
        return refused(StatusCode::NOT_FOUND);
    };
    let found = clips.get("clips").and_then(|c| c.as_array()).and_then(|c| {
        c.iter()
            .find(|clip| clip["shape"] == shape)
            .map(|clip| &clip["source"])
    });
    let Some((size, kind)) =
        found.and_then(|s| Some((s["size"].as_u64()?, s["contentType"].as_str()?)))
    else {
        return refused(StatusCode::NOT_FOUND);
    };
    let asked = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    let (first, last) = match asked {
        Some(asked) => match range(asked, size) {
            Some(found) => found,
            None => return refused(StatusCode::RANGE_NOT_SATISFIABLE),
        },
        None => (0, size.saturating_sub(1)),
    };
    let request = serde_json::json!({
        "handle": handle, "slide": slide, "shape": shape,
        "from": first, "length": last + 1 - first,
    });
    let Ok(request) = serde_json::from_value(request) else {
        return refused(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let Ok(frame) = app.kernkraft().slides_media_bytes(request) else {
        return refused(StatusCode::NOT_FOUND);
    };
    // The frame is the length of its JSON head, the head and then the bytes.
    let Some(bytes) = frame
        .get(..4)
        .and_then(|l| l.try_into().ok())
        .map(u32::from_le_bytes)
        .and_then(|l| frame.get(4 + l as usize..))
    else {
        return refused(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, kind)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, bytes.len())
        // The show's page has another origin than the scheme.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    if asked.is_some() {
        response = response.status(StatusCode::PARTIAL_CONTENT).header(
            header::CONTENT_RANGE,
            format!("bytes {first}-{last}/{size}"),
        );
    }
    response
        .body(bytes.to_vec())
        .unwrap_or_else(|_| refused(StatusCode::INTERNAL_SERVER_ERROR))
}
