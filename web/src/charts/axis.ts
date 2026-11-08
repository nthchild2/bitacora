import { scaleUtc } from 'd3-scale';
import { utcFormat } from 'd3-time-format';
import { utcYear, utcMonth } from 'd3-time';

const fYear = utcFormat('%Y'), fMon = utcFormat('%b'), fMonYear = utcFormat('%b %Y'), fDay = utcFormat('%-d %b');

/** Time ticks that label years on wide spans and months or days on narrow ones. */
export function timeTicks(from: number, to: number, width: number): { t: number; label: string; major: boolean }[] {
  const x = scaleUtc().domain([from, to]).range([0, width]);
  const ticks = x.ticks(Math.max(2, Math.floor(width / 84)));
  const spanDays = (to - from) / 864e5;
  return ticks.map(d => {
    const ms = +d;
    const isYear = +utcYear.floor(d) === ms, isMonth = +utcMonth.floor(d) === ms;
    let label: string;
    if (spanDays > 1100) label = fYear(d);
    else if (spanDays > 120) label = isYear ? fYear(d) : isMonth ? fMon(d) : fDay(d);
    else label = isMonth && isYear ? fMonYear(d) : fDay(d);
    return { t: ms, label, major: isYear };
  });
}
