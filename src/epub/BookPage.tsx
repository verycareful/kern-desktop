// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ElementType } from "react";
import type { BookBlock, BookHandle } from "../ipc";
import { BlockText } from "./BlockText";
import { BookPicture } from "./BookPicture";
import { groupBlocks, type ListPiece, type Numbered, type Piece } from "./groups";

// A chapter as the reading view shows it: the engine's blocks as headings, paragraphs, lists,
// tables, quotes and pictures. The publisher's styling is not reproduced.

function tagOf(block: BookBlock): ElementType {
  switch (block.kind) {
    case "heading":
      return `h${Math.min(Math.max(block.level ?? 1, 1), 6)}` as ElementType;
    case "preformatted":
      return "pre";
    default:
      return "p";
  }
}

function One({
  handle,
  editable,
  one,
  as,
}: {
  handle: BookHandle;
  editable: boolean;
  one: Numbered;
  as?: ElementType;
}) {
  const { block, index } = one;
  if (block.kind === "rule") return <hr data-block={index} />;
  if (block.kind === "picture") {
    return (
      <BookPicture
        handle={handle}
        index={index}
        entry={block.picture?.entry ?? null}
        alt={block.picture?.alt ?? ""}
      />
    );
  }
  return (
    <BlockText
      as={as ?? tagOf(block)}
      index={index}
      runs={block.runs}
      rtl={block.rtl}
      editable={editable}
    />
  );
}

interface Shared {
  handle: BookHandle;
  /** The text of the blocks can be typed in. */
  editable: boolean;
}

function List({ list, ...shared }: Shared & { list: ListPiece }) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag>
      {list.items.map((item) => (
        <li key={item.index}>
          <One {...shared} one={item} as={item.block.kind === "listItem" ? "div" : undefined} />
          {item.lists.map((under) => (
            <List key={under.items[0]!.index} {...shared} list={under} />
          ))}
        </li>
      ))}
    </Tag>
  );
}

const keyOf = (piece: Piece): number => {
  switch (piece.type) {
    case "block":
      return piece.index;
    case "list":
      return piece.items[0]!.index;
    case "quote":
      return keyOf(piece.pieces[0]!);
    case "table":
      return piece.rows[0]!.cells[0]!.blocks[0]!.index;
  }
};

function Shown({ piece, ...shared }: Shared & { piece: Piece }) {
  switch (piece.type) {
    case "block":
      return <One {...shared} one={piece} />;
    case "list":
      return <List {...shared} list={piece} />;
    case "quote":
      return (
        <blockquote>
          {piece.pieces.map((p) => (
            <Shown key={keyOf(p)} {...shared} piece={p} />
          ))}
        </blockquote>
      );
    case "table":
      return (
        <table>
          <tbody>
            {piece.rows.map((row) => (
              <tr key={row.cells[0]!.blocks[0]!.index}>
                {row.cells.map((cell) => {
                  const Cell = cell.header ? "th" : "td";
                  return (
                    <Cell key={cell.blocks[0]!.index}>
                      {cell.blocks.map((one) => (
                        <One key={one.index} {...shared} one={one} />
                      ))}
                    </Cell>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

export function BookPage(props: Shared & { blocks: readonly BookBlock[] }) {
  const { blocks, ...shared } = props;
  if (blocks.length === 0) return <p className="kern-book-missing">This chapter is empty.</p>;
  return (
    <>
      {groupBlocks(blocks).map((piece) => (
        <Shown key={keyOf(piece)} {...shared} piece={piece} />
      ))}
    </>
  );
}
