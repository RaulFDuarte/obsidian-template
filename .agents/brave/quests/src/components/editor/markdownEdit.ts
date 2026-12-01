/**
 * Line rules of the note editor, in plain TS (no CodeMirror): task checkboxes
 * (Obsidian's statuses, not only GFM's) and how Enter continues a list.
 */

const TASK = /^(\s*)([-*+]|\d+[.)])(\s+)\[(.)\](?=\s|$)/;

/** A task line's checkbox: where `[x]` is (offsets in the line), its status, and where the text starts. */
export function taskAt(line: string): { markFrom: number; boxFrom: number; boxTo: number; status: string; textFrom: number } | undefined {
  const match = TASK.exec(line);
  if (!match) return undefined;
  const markFrom = match[1]!.length;
  const boxFrom = markFrom + match[2]!.length + match[3]!.length;
  const boxTo = boxFrom + 3;
  const space = /^\s?/.exec(line.slice(boxTo))![0].length;
  return { markFrom, boxFrom, boxTo, status: match[4]!, textFrom: boxTo + space };
}

/** A click on the checkbox: open becomes done; any other status (done, cancelled, in progress) opens again. */
export const toggledStatus = (status: string) => (status === ' ' ? 'x' : ' ');

/** Done or cancelled: the text is struck through. */
export const isClosedStatus = (status: string) => status === 'x' || status === 'X' || status === '-';

const ITEM = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[.\]\s)?/;

/**
 * Enter at the end of a list item: the next line starts with the same marker
 * (the next number, an empty checkbox). On an empty item, Enter ends the list
 * instead (the marker is removed). Undefined when the line is not a list item.
 */
export function continueList(line: string): { kind: 'continue'; insert: string } | { kind: 'end'; markerLength: number } | undefined {
  const match = ITEM.exec(line);
  if (!match) return undefined;
  if (!line.slice(match[0].length).trim()) return { kind: 'end', markerLength: line.length };
  const indent = match[1]!;
  const marker = match[3] ? `${Number(match[3]) + 1}${match[4]}` : match[2]!;
  return { kind: 'continue', insert: `\n${indent}${marker}${match[5]}${match[6] ? '[ ] ' : ''}` };
}
