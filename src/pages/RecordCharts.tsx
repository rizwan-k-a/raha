// The two charts on a record. They load separately from the record page, so a record's text and
// controls appear before the chart kit has downloaded; each chart's slot keeps its final size meanwhile.
import { AreaChart, Area } from "@/components/charts/area-chart";
import { LineChart, Line } from "@/components/charts/line-chart";
import { Grid } from "@/components/charts/grid";
import { XAxis } from "@/components/charts/x-axis";
import { ChartTooltip } from "@/components/charts/tooltip";
import { ReferenceArea } from "@/components/charts/reference-area";

export function RecordingChart({ data, t, discharge, ratio }: { data: { date: Date; happened: number; recorded: number }[]; t: number; discharge: number; ratio: string }) {
  return <AreaChart data={data} aspectRatio={ratio} margin={{ top: 13, right: 13, bottom: 34, left: 13 }}>
    <Grid horizontal />
    <ReferenceArea x1={new Date(t)} x2={new Date(discharge)} fill="var(--gold-soft)" fillOpacity={0.55} fadeEdges={false} />
    <Area dataKey="happened" fill="var(--gold-bright)" stroke="var(--gold-bright)" fillOpacity={0.18} />
    <Area dataKey="recorded" fill="var(--green)" stroke="var(--green)" fillOpacity={0.28} />
    <XAxis />
    <ChartTooltip rows={(pt) => [
      { color: "var(--gold-bright)", label: "Had happened", value: Number(pt.happened) },
      { color: "var(--green)", label: "Written down", value: Number(pt.recorded) },
    ]} />
  </AreaChart>;
}

export function PhqChart({ data, ratio }: { data: { date: Date; score: number }[]; ratio: string }) {
  return <LineChart data={data} aspectRatio={ratio} margin={{ top: 21, right: 21, bottom: 34, left: 21 }}>
    <Grid horizontal />
    <Line dataKey="score" stroke="var(--green)" strokeWidth={2.5} showMarkers />
    <XAxis />
    <ChartTooltip rows={(pt) => [{ color: "var(--green)", label: "PHQ-9 total", value: Number(pt.score) }]} />
  </LineChart>;
}
