// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// A small EPUB 3 book for the specs, written by hand from EPUB 3.3: the contents and a chapter
// for each text given, each holding that one paragraph. The parts are stored in the zip
// without compression, with `mimetype` first.

import { zip } from "./pptx";

const xhtml = (title: string, body: string) =>
  `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title></head><body>${body}</body></html>`;

export function book(texts: string[]): Buffer {
  const chapters = texts.map((text, i) => ({ id: `c${i + 1}`, title: `Part ${i + 1}`, text }));
  const manifest = chapters
    .map((c) => `<item id="${c.id}" href="${c.id}.xhtml" media-type="application/xhtml+xml"/>`)
    .join("");
  const spine = chapters.map((c) => `<itemref idref="${c.id}"/>`).join("");
  const contents = chapters.map((c) => `<li><a href="${c.id}.xhtml">${c.title}</a></li>`).join("");
  return zip([
    ["mimetype", "application/epub+zip"],
    [
      "META-INF/container.xml",
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ],
    [
      "OEBPS/book.opf",
      `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:00000000-0000-4000-8000-000000000000</dc:identifier><dc:title>Spec book</dc:title><dc:language>en-GB</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${manifest}</manifest><spine>${spine}</spine></package>`,
    ],
    ["OEBPS/nav.xhtml", xhtml("Contents", `<nav epub:type="toc"><ol>${contents}</ol></nav>`)],
    ...chapters.map((c): [string, string] => [
      `OEBPS/${c.id}.xhtml`,
      xhtml(c.title, `<p>${c.text}</p>`),
    ]),
  ]);
}
