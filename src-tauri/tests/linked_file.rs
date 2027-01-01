// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Where a link in a Markdown file leads, and the heading it asks for.

use std::fs;
use std::os::unix::fs::symlink;
use std::path::Path;

use kern_lib::linked_file::{heading_ask, heading_take, linked_file, HeadingState, LinkedFile};
use kernkraft_tauri::WirePath;
use tauri::async_runtime::block_on;
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::{App, Manager};

fn app() -> App<MockRuntime> {
    mock_builder()
        .plugin(kernkraft_tauri::init())
        .manage(HeadingState::default())
        .build(mock_context(noop_assets()))
        .unwrap()
}

fn follow(app: &App<MockRuntime>, document: &Path, link: &str) -> LinkedFile {
    let document = WirePath::from(document);
    block_on(linked_file(app.handle().clone(), document, link.to_owned())).unwrap()
}

fn file(path: &Path) -> LinkedFile {
    LinkedFile::File {
        path: WirePath::from(path),
    }
}

#[test]
fn a_link_leads_from_the_documents_folder() {
    let app = app();
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("docs/more")).unwrap();
    fs::write(root.join("README.md"), "# A\n").unwrap();
    fs::write(root.join("docs/my guide.md"), "# B\n").unwrap();
    fs::write(root.join("docs/data.zip"), b"PK\x03\x04").unwrap();
    fs::write(root.join("docs/talk.pptx"), b"PK\x03\x04").unwrap();
    let readme = root.join("README.md");
    let guide = root.join("docs/my guide.md");

    assert_eq!(follow(&app, &readme, "docs/my guide.md"), file(&guide));
    assert_eq!(follow(&app, &readme, "/docs/my guide.md"), file(&guide));
    assert_eq!(follow(&app, &guide, "../README.md"), file(&readme));
    assert_eq!(follow(&app, &guide, "./more/../my guide.md"), file(&guide));
    assert_eq!(follow(&app, &readme, "docs"), LinkedFile::Folder);
    assert_eq!(follow(&app, &guide, ".."), LinkedFile::Folder);
    assert_eq!(
        follow(&app, &readme, "docs/data.zip"),
        LinkedFile::OtherType
    );
    assert_eq!(
        follow(&app, &readme, "docs/talk.pptx"),
        file(&root.join("docs/talk.pptx"))
    );
    assert_eq!(follow(&app, &readme, "gone.md"), LinkedFile::Missing);
    assert_eq!(follow(&app, &readme, "README.md/x"), LinkedFile::Missing);
}

#[test]
fn a_folder_up_from_a_linked_folder_is_the_one_the_system_goes_to() {
    let app = app();
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("real/inner")).unwrap();
    fs::create_dir(root.join("here")).unwrap();
    symlink(root.join("real/inner"), root.join("here/link")).unwrap();
    fs::write(root.join("real/a.md"), "real\n").unwrap();
    fs::write(root.join("here/a.md"), "here\n").unwrap();
    let document = root.join("here/index.md");
    let found = follow(&app, &document, "link/../a.md");
    assert_eq!(found, file(&root.join("real/a.md")));
}

#[test]
fn a_heading_is_taken_once_by_any_name_of_the_file() {
    let app = app();
    let dir = tempfile::tempdir().unwrap();
    let (real, link) = (dir.path().join("a.md"), dir.path().join("b.md"));
    fs::write(&real, "# A\n").unwrap();
    symlink(&real, &link).unwrap();
    let wire = |path: &Path| WirePath::from(path);
    let take = |path: &Path| block_on(heading_take(app.state(), wire(path))).unwrap();

    assert_eq!(take(&real), None);
    let handle = app.handle().clone();
    block_on(heading_ask(
        handle,
        app.state(),
        wire(&real),
        "setup".into(),
    ))
    .unwrap();
    assert_eq!(take(&dir.path().join("other.md")), None);
    assert_eq!(take(&link).as_deref(), Some("setup"));
    assert_eq!(take(&real), None);
}
