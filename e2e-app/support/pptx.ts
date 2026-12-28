// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { inflateRawSync } from "node:zlib";
//
// A small PowerPoint deck for the specs, written by hand from ECMA-376 Part 1: a presentation
// with one master, one layout and one theme, and a slide for each text given, each with a red
// rectangle over the left half of the slide. The parts are stored in the zip without
// compression.

import { crc32 } from "node:zlib";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS = `xmlns:a="${A}" xmlns:p="${P}" xmlns:r="${R}"`;
const KINDS = "application/vnd.openxmlformats-officedocument.presentationml";

/** The slide is 4:3, 720 by 540 points; lengths are in EMU, 12700 to the point. */
const EMU = 12700;
export const SLIDE_PT = { width: 720, height: 540 };

const rels = (list: [string, string, string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ([id, type, target]) =>
        // A type from another family is given whole.
        `<Relationship Id="${id}" Type="${type.startsWith("http") ? type : `${R}/${type}`}" Target="${target}"/>`
    )
    .join("")}</Relationships>`;

const tree = (shapes: string) =>
  `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree>`;

const slideXml = (text: string) =>
  `<p:sld ${NS}><p:cSld>${tree(
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Red"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${(SLIDE_PT.width / 2) * EMU}" cy="${SLIDE_PT.height * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`
  )}</p:cSld></p:sld>`;

function theme(): string {
  const colours = [
    ["dk1", "000000"],
    ["lt1", "FFFFFF"],
    ["dk2", "000080"],
    ["lt2", "C0C0C0"],
    ["accent1", "00FF00"],
    ["accent2", "FF0000"],
    ["accent3", "0000FF"],
    ["accent4", "FFFF00"],
    ["accent5", "00FFFF"],
    ["accent6", "FF00FF"],
    ["hlink", "0000EE"],
    ["folHlink", "551A8B"],
  ]
    .map(([name, rgb]) => `<a:${name}><a:srgbClr val="${rgb}"/></a:${name}>`)
    .join("");
  const fonts = '<a:latin typeface="Carlito"/><a:ea typeface=""/><a:cs typeface=""/>';
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  return `<a:theme xmlns:a="${A}"><a:themeElements><a:clrScheme name="t">${colours}</a:clrScheme><a:fontScheme name="t"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme><a:fmtScheme name="t"><a:fillStyleLst>${solid}${solid}${solid}</a:fillStyleLst><a:lnStyleLst><a:ln w="12700"/><a:ln w="25400"/><a:ln w="38100"/></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>${solid}${solid}${solid}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

/** A zip of stored entries (PKWARE APPNOTE 4.3). */
export function zip(parts: [string, string | Buffer][]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of parts) {
    const data = typeof text === "string" ? Buffer.from(text, "utf8") : text;
    const nameBytes = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const CLIP_RATE = 8000;
export const CLIP_SECONDS = 2;

/** Silence as a WAV file: one channel of 16-bit samples. */
function wav(): Buffer {
  const bytes = CLIP_RATE * CLIP_SECONDS * 2;
  const file = Buffer.alloc(44 + bytes);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + bytes, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(CLIP_RATE, 24);
  file.writeUInt32LE(CLIP_RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(bytes, 40);
  return file;
}

/** An audio clip as PowerPoint embeds one (MS-PPTX `p14:media`). */
const CLIP = `<p:pic><p:nvPicPr><p:cNvPr id="9" name="Chime"/><p:cNvPicPr/><p:nvPr><a:audioFile r:link="rId2"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="rId3"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill/><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

/** The relationships of the slide with the clip: its layout, the clip and the embedded media. */
const clipRels = (): string =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio" Target="../media/chime.wav"/><Relationship Id="rId3" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="../media/chime.wav"/></Relationships>`;

/** The bytes of a deck with one slide for each of `texts`; `clip` puts audio on the first. */
export function deck(texts: string[], clip = false, macros?: Buffer): Buffer {
  const types = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="wav" ContentType="audio/wav"/><Override PartName="/ppt/presentation.xml" ContentType="${KINDS}.presentation.main+xml"/></Types>`;
  const slideRels: [string, string, string][] = texts.map((_, i) => [
    `rId${i + 2}`,
    "slide",
    `slides/slide${i + 1}.xml`,
  ]);
  const ids = texts.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("");
  // With a macro project the file is a `.pptm`, and pressing the first slide's shape runs `Go`.
  const contentTypes = macros
    ? types
        .replace(
          `${KINDS}.presentation.main+xml`,
          "application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml"
        )
        .replace(
          "</Types>",
          '<Override PartName="/ppt/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>'
        )
    : types;
  const project: [string, string, string][] = macros
    ? [
        [
          "rIdVba",
          "http://schemas.microsoft.com/office/2006/relationships/vbaProject",
          "vbaProject.bin",
        ],
      ]
    : [];
  const parts: [string, string | Buffer][] = [
    ["[Content_Types].xml", contentTypes],
    ["_rels/.rels", rels([["rId1", "officeDocument", "ppt/presentation.xml"]])],
    [
      "ppt/presentation.xml",
      `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${SLIDE_PT.width * EMU}" cy="${SLIDE_PT.height * EMU}"/></p:presentation>`,
    ],
    [
      "ppt/_rels/presentation.xml.rels",
      rels([["rId1", "slideMaster", "slideMasters/slideMaster1.xml"], ...slideRels, ...project]),
    ],
    [
      "ppt/slideMasters/slideMaster1.xml",
      `<p:sldMaster ${NS}><p:cSld>${tree("")}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:txStyles/></p:sldMaster>`,
    ],
    [
      "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      rels([
        ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
        ["rId2", "theme", "../theme/theme1.xml"],
      ]),
    ],
    [
      "ppt/slideLayouts/slideLayout1.xml",
      `<p:sldLayout ${NS}><p:cSld>${tree("")}</p:cSld></p:sldLayout>`,
    ],
    [
      "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    ],
    ["ppt/theme/theme1.xml", theme()],
    ...texts.flatMap((text, i): [string, string][] => [
      [
        `ppt/slides/slide${i + 1}.xml`,
        clip && i === 0
          ? slideXml(text).replace("</p:spTree>", `${CLIP}</p:spTree>`)
          : macros && i === 0
            ? slideXml(text).replace(
                'name="Red"/>',
                'name="Red"><a:hlinkClick r:id="" action="ppaction://macro?name=Module1.Go"/></p:cNvPr>'
              )
            : slideXml(text),
      ],
      [
        `ppt/slides/_rels/slide${i + 1}.xml.rels`,
        clip && i === 0
          ? clipRels()
          : rels([["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"]]),
      ],
    ]),
  ];
  if (clip) parts.push(["ppt/media/chime.wav", wav()]);
  if (macros) parts.push(["ppt/vbaProject.bin", macros]);
  return zip(parts);
}

/** One part of a ZIP archive, found by its local header. */
export function part(archive: Buffer, name: string): Buffer {
  for (let at = 0; at + 4 <= archive.length; at++) {
    // The central directory's entries have the sizes, which a local header may leave out.
    if (archive.readUInt32LE(at) !== 0x02014b50) continue;
    const length = archive.readUInt16LE(at + 28);
    if (archive.toString("utf8", at + 46, at + 46 + length) !== name) continue;
    const size = archive.readUInt32LE(at + 20);
    const local = archive.readUInt32LE(at + 42);
    const data = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const stored = archive.subarray(data, data + size);
    return archive.readUInt16LE(at + 10) === 0 ? stored : inflateRawSync(stored);
  }
  throw new Error(`no part ${name}`);
}
