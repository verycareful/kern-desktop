// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import { epubImage, toWireError, type BookHandle } from "../ipc";
import { errorText } from "../ops/error-text";

// One picture of a book, from the bytes the book holds, drawn by the page's own image loader
// under a blob address. A picture the book does not hold (one on the web) is never fetched.

export function BookPicture(props: {
  handle: BookHandle;
  index: number;
  entry: string | null;
  alt: string;
}) {
  const { handle, index, entry, alt } = props;
  const [shown, setShown] = useState<{ url: string } | { failure: string } | null>(null);
  useEffect(() => {
    if (entry === null) return;
    let alive = true;
    let url: string | null = null;
    epubImage(handle, entry).then(
      (picture) => {
        if (!alive) return;
        url = URL.createObjectURL(
          new Blob([new Uint8Array(picture.bytes)], { type: picture.type })
        );
        setShown({ url });
      },
      (e: unknown) => {
        if (alive) setShown({ failure: errorText(toWireError(e)) });
      }
    );
    return () => {
      alive = false;
      if (url !== null) URL.revokeObjectURL(url);
      setShown(null);
    };
  }, [handle, entry]);

  const failure = shown !== null && "failure" in shown ? shown.failure : null;
  // A picture that cannot be shown is told of, with the words the book has for it.
  const missing = entry === null || failure !== null;
  return (
    <figure data-block={index} className="kern-book-picture">
      {shown !== null && "url" in shown && <img src={shown.url} alt={alt} />}
      {entry === null && (
        <p className="kern-book-missing">A picture that is not in the book is not shown.</p>
      )}
      {failure !== null && (
        <p className="kern-book-missing">A picture could not be read: {failure}</p>
      )}
      {missing && alt !== "" && <figcaption className="kern-book-missing">{alt}</figcaption>}
    </figure>
  );
}
