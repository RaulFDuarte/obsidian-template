/**
 * The analog dial, drawn in SVG. All the behaviour is in dial.ts; this file only
 * draws a DialState and turns pointer and wheel events into DialInputs.
 *
 * API
 *   <Dial mode="absolute" time="14:00" onCommit={({ time }) => …} />
 *   <Dial mode="relative" from="12:30" onCommit={({ time, offset }) => …} />
 * Props (both modes):
 * - `blocks?: DialBlock[]`: the day's blocks, drawn as arcs on the rim.
 * - `active?` (default true): owns the keyboard while mounted (see useKeyCapture).
 * - `size?` (px, default 216).
 * - `onCommit({ time, offset })`: Enter. `offset` is 0 in absolute mode; in relative mode
 *   it is the minutes added (+30 when Enter came before any turn).
 * - `onCancel?()`: Esc. `onChange?(state)`, `onLegend?(legend)` for the page's key legend.
 * Relative only: `maxOffset?` (minutes; default up to 23:59).
 *
 *   <DialFace state={…} blocks={…} onInput={…} />
 * The bare face, for hosts that keep the DialState themselves (the DayStrip's level 2).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  blockArcs, committedOffset, dialLegend, dialTime, hourAngle, initDial, isAfternoon, laps, minuteAngle, reduceDial,
  relativeLabel, sweep, angleOf, type DialBlock, type DialInput, type DialLegend, type DialState,
} from './dial.ts';
import type { Hhmm } from './datas.ts';
import { useKeyCapture, useWheelSteps } from './teclas.ts';
import './Dial.css';

/** Face geometry, in viewBox units (the box is 2 × EDGE wide). */
const EDGE = 108;
const FACE = 90;
const RIM = 99;
const MINUTE_HAND = 76;
const HOUR_HAND = 48;

function point(radius: number, angle: number): [number, number] {
  const radians = (angle * Math.PI) / 180;
  return [radius * Math.sin(radians), -radius * Math.cos(radians)];
}

function arcPath(radius: number, start: number, end: number): string {
  if (end - start >= 359.99) {
    // A full ring: two half arcs (one arc command cannot close on itself).
    const [x0, y0] = point(radius, start);
    const [x1, y1] = point(radius, start + 180);
    return `M ${x0} ${y0} A ${radius} ${radius} 0 1 1 ${x1} ${y1} A ${radius} ${radius} 0 1 1 ${x0} ${y0}`;
  }
  const [x0, y0] = point(radius, start);
  const [x1, y1] = point(radius, end);
  return `M ${x0} ${y0} A ${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface DialFaceProps {
  state: DialState;
  blocks?: readonly DialBlock[];
  size?: number;
  /** Mouse and wheel; omit for a face that only shows. */
  onInput?: (input: DialInput) => void;
  /** Draws the face dimmed (a level that is not the active one). */
  muted?: boolean;
}

export function DialFace({ state, blocks = [], size = 216, onInput, muted = false }: DialFaceProps) {
  const svg = useRef<SVGSVGElement>(null);
  const arcs = useMemo(() => blockArcs(state, blocks), [state, blocks]);
  const relative = state.mode === 'relative';
  const collision = arcs.find((arc) => arc.hit);

  const locate = (event: { clientX: number; clientY: number }) => {
    const box = svg.current!.getBoundingClientRect();
    const scale = (2 * EDGE) / box.width;
    const dx = (event.clientX - (box.left + box.width / 2)) * scale;
    const dy = (event.clientY - (box.top + box.height / 2)) * scale;
    return { angle: angleOf(dx, dy), radius: Math.hypot(dx, dy) / FACE, dx };
  };

  useWheelSteps(svg, (steps, event) => {
    if (!onInput) return;
    // Wheel up turns forward. Left half = hour, right half = minute (absolute).
    onInput({ type: 'wheel', steps: -steps, side: locate(event).dx < 0 ? 'left' : 'right', fine: event.shiftKey });
  });

  const minute = minuteAngle(state);
  const hour = hourAngle(state);
  const time = dialTime(state);
  const [hh, mm] = time.split(':');
  const focusHour = !relative && state.focus === 'hour';
  const label = relative ? relativeLabel(state) : undefined;
  /** Click on the hour or the minute of the readout selects it (the pointer must not start a drag). */
  const selectable = (hand: 'hour' | 'minute') =>
    onInput ? { onPointerDown: (event: { stopPropagation: () => void }) => event.stopPropagation(), onClick: () => onInput({ type: 'select', hand }) } : {};

  return (
    <svg
      ref={svg}
      className={`dial${muted ? ' dial--muted' : ''}${onInput ? ' dial--interactive' : ''}${state.drag ? ' dial--dragging' : ''}`}
      viewBox={`${-EDGE} ${-EDGE} ${2 * EDGE} ${2 * EDGE}`}
      width={size}
      height={size}
      role="slider"
      aria-label={relative ? 'Adiar' : 'Hora'}
      aria-valuetext={relative ? `${label!.offset}, ${time}` : time}
      onPointerDown={(event) => {
        if (!onInput || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const { angle, radius } = locate(event);
        onInput({ type: 'drag-start', angle, radius });
      }}
      onPointerMove={(event) => {
        if (onInput && state.drag) onInput({ type: 'drag-move', angle: locate(event).angle, fine: event.shiftKey });
      }}
      onPointerUp={() => onInput && state.drag && onInput({ type: 'drag-end' })}
      onPointerCancel={() => onInput && state.drag && onInput({ type: 'drag-end' })}
    >
      <circle className="dial__face" r={FACE} />

      {arcs.map((arc, i) => (
        <path
          key={i}
          className={`dial__arc dial__arc--${arc.tone}${arc.hit ? ' dial__arc--hit' : ''}`}
          d={arcPath(RIM, arc.startAngle + 0.6, Math.max(arc.startAngle + 1.2, arc.endAngle - 0.6))}
        >
          {arc.label && <title>{arc.label}</title>}
        </path>
      ))}

      {Array.from({ length: 60 }, (_, i) => {
        const major = i % 5 === 0;
        const [x0, y0] = point(FACE - (major ? 9 : 5), i * 6);
        const [x1, y1] = point(FACE - 2, i * 6);
        return <line key={i} className={major ? 'dial__tick dial__tick--major' : 'dial__tick'} x1={r2(x0)} y1={r2(y0)} x2={r2(x1)} y2={r2(y1)} />;
      })}

      {relative
        ? ['00', '15', '30', '45'].map((text, i) => {
            const [x, y] = point(FACE - 22, i * 90);
            return <text key={text} className="dial__number dial__number--mono" x={r2(x)} y={r2(y)}>{text}</text>;
          })
        : Array.from({ length: 12 }, (_, i) => {
            const [x, y] = point(FACE - 21, i * 30);
            return (
              <text
                key={i}
                className={`dial__number${onInput ? ' dial__number--pick' : ''}`}
                x={r2(x)}
                y={r2(y)}
                onPointerDown={onInput ? (event) => event.stopPropagation() : undefined}
                onClick={onInput ? () => onInput({ type: 'pick', number: i === 0 ? 12 : i }) : undefined}
              >
                {i === 0 ? 12 : i}
              </text>
            );
          })}

      {relative && laps(state) > 0 && <path className="dial__sweep dial__sweep--lap" d={arcPath(FACE - 2, 0, 360)} />}
      {relative && sweep(state) > 0 && <path className="dial__sweep" d={arcPath(FACE - 2, 0, sweep(state))} />}

      {!relative && (
        <Hand className={`dial__hand dial__hand--hour${focusHour ? ' dial__hand--focus' : ''}`} angle={hour} length={HOUR_HAND} />
      )}
      <Hand
        className={`dial__hand dial__hand--minute${!focusHour ? ' dial__hand--focus' : ''}${relative && state.offset === 0 ? ' dial__hand--idle' : ''}`}
        angle={minute}
        length={MINUTE_HAND}
      />
      <circle className="dial__pivot" r={4} />

      <g className="dial__readout" transform="translate(0 33)">
        <rect className="dial__plate" x={-46} y={-19} width={92} height={collision ? 47 : 38} rx={9} />
        {relative ? (
          <>
            <text className={`dial__big${state.offset === 0 ? ' dial__big--hint' : ''}${label!.offset.length > 8 ? ' dial__big--long' : ''}`} y={-1}>
              {label!.offset}
            </text>
            <text className="dial__small" y={13}>{label!.time}</text>
          </>
        ) : (
          <>
            <text className="dial__big" y={-1}>
              <tspan {...selectable('hour')} className={`${focusHour ? 'dial__part--focus' : ''}${onInput ? ' dial__part--pick' : ''}`}>{hh}</tspan>
              <tspan>:</tspan>
              <tspan {...selectable('minute')} className={`${!focusHour ? 'dial__part--focus' : ''}${onInput ? ' dial__part--pick' : ''}`}>{mm}</tspan>
            </text>
            <text className="dial__small" y={13}>{isAfternoon(state) ? 'TARDE' : 'MANHÃ'}</text>
          </>
        )}
        {collision && (
          <text className="dial__collision" y={23}>
            {`colide: ${collision.label ?? 'bloco'}`.slice(0, 22)}
          </text>
        )}
      </g>
    </svg>
  );
}

function Hand({ className, angle, length }: { className: string; angle: number; length: number }) {
  const [x, y] = point(length, angle);
  const [bx, by] = point(-10, angle);
  return (
    <g className={className}>
      <line x1={r2(bx)} y1={r2(by)} x2={r2(x)} y2={r2(y)} />
      <circle className="dial__knob" cx={r2(x)} cy={r2(y)} r={4.5} />
    </g>
  );
}

type DialProps = {
  blocks?: readonly DialBlock[];
  active?: boolean;
  size?: number;
  onCommit: (result: { time: Hhmm; offset: number }) => void;
  onCancel?: () => void;
  onChange?: (state: DialState) => void;
  onLegend?: (legend: DialLegend) => void;
} & ({ mode: 'absolute'; time: Hhmm } | { mode: 'relative'; from: Hhmm; maxOffset?: number });

export function Dial(props: DialProps) {
  const { blocks, active = true, size, onCommit, onCancel, onChange, onLegend } = props;
  const [state, setState] = useState(() =>
    initDial(props.mode === 'absolute' ? { mode: 'absolute', time: props.time } : { mode: 'relative', from: props.from, maxOffset: props.maxOffset }),
  );
  const current = useRef(state);
  current.current = state;

  const apply = (input: DialInput): boolean => {
    const result = reduceDial(current.current, input);
    if (result.state !== current.current) {
      current.current = result.state;
      setState(result.state);
    }
    if (result.done === 'commit') {
      const s = result.state;
      onCommit({ time: dialTime(s), offset: committedOffset(s) });
    } else if (result.done === 'cancel') onCancel?.();
    return result.handled;
  };

  useKeyCapture(active, (key) => apply({ type: 'key', ...key }));

  useEffect(() => onChange?.(state), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const legendKey = JSON.stringify(dialLegend(state));
  useEffect(() => onLegend?.(dialLegend(state)), [legendKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return <DialFace state={state} blocks={blocks} size={size} onInput={apply} />;
}

