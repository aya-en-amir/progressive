import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useState } from "react";

//TODO: refactor into robust CSS
const COLOR_PALETTE = [
  "#e07a5f", "#3d5a80", "#81b29a", "#f2cc8f",
  "#9c6644", "#606c38", "#bc6c25", "#6d597a",
];
const DASH_CYCLE = [undefined, "6 4", "1 4", "5 3", "3 3", "8 2"];

function fetchGoalKeys({ type }) {
  //TODO: fetch goals from backend
  return([]);
}

function buildGoalConfig(goalKeys) {
  return goalKeys.map((key, i) => ({
    key,
    color: COLOR_PALETTE[i % COLOR_PALETTE.length],
    strokeWidth: 1.5,
    dash: DASH_CYCLE[i % DASH_CYCLE.length],
  }));
}

export default function Home() {
  return (
    <GoalChart />
  );
}

function GoalChart({ data }) {
  const goalKeys = fetchGoalKeys(type="quant")
  const goals = buildGoalConfig(goalKeys);
  // TODO: const data = "";
  return (
    <div className="chart-wrap">
      <ResponsiveContainer width="100%" height={320}>
        <LineChart data={data} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
          <CartesianGrid stroke="#e6e1d6" vertical={false} />
          <XAxis dataKey="week" stroke="#8a8375" fontSize={12} tickLine={false} />
          <YAxis stroke="#8a8375" fontSize={12} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={{
              background: "#fbf9f4",
              border: "1px solid #e0dacb",
              fontSize: 13,
            }}
          />
          {goals.map(({ key, color, strokeWidth, dash }) => (
            <Line
              key={key}
              type="monotone"
              dataKey={key}
              stroke={color}
              strokeWidth={strokeWidth}
              dot={false}
              strokeDasharray={dash}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <div className="legend">
        {goals.map(({ key, color }) => (
          <span key={key} className="legend-item">
            <i style={{ background: color }} />
            {key}
          </span>
        ))}
      </div>
    </div>
  );
}

function MilestoneCard({ milestone }) {
    return (
        <div className="milestone-card">
            <div className="milestone-head">
                <h4>{milestone.title}</h4>
                <span className="deadline-label">
                    {milestone.deadline ? `Deadline ${milestone.deadline}` : ""}
                </span>
            </div>
            <p className="where">{milestone.where}</p>
            <label className="next-step">
                <input type="checkbox" readOnly checked={milestone.lastStepDone} />
                {milestone.next}
            </label>
        </div>
    );
}

function EntrySlip({ onSubmit }) {
  const [saved, setSaved] = useState(false);
  const [values, setValues] = useState();

  function handleChange(field, raw) {
    setSaved(false);
    setValues((prev) => ({ ...prev, [field]: raw }));
  }

  function handleFile() {
    onSubmit(values);
    setSaved(true);
  }

  const fields = fetchGoalKeys(type="all");

}
