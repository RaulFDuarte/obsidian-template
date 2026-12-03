/**
 * Time components of the Quests: the day strip, the analog dial and the pt-BR
 * parser of the mission creator. Logic (plain TS, portable to Android and Wear OS)
 * lives in the lowercase files; React and CSS in the capitalized ones.
 * Each file documents its API at the top.
 */

export * from './datas.ts';
export * from './areas.ts';
export * from './parser.ts';
export * from './texto.ts';
export * from './dial.ts';
export * from './dayStrip.ts';
export { keyInput, useKeyCapture, useWheelSteps, type KeyInput } from './teclas.ts';
export { Dial, DialFace, type DialFaceProps } from './Dial.tsx';
export { DayStrip, type DayStripProps } from './DayStrip.tsx';
