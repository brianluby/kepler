import type { HandoffDetail } from "@kepler/backend/protocol";
import { useId, useState } from "react";
import controls from "../../components/controls.module.css";
import { ChecklistIcon, ChevronIcon } from "../../components/icons";
import { Check, OpenTask } from "./Marks";
import styles from "./Tasks.module.css";

type Tasks = HandoffDetail["tasks"];
type Filter = "All" | "Remaining" | "Completed";
function Task({
  task,
  expanded,
  toggle,
}: {
  task: Tasks[number];
  expanded: boolean;
  toggle?: () => void;
}) {
  const id = useId();
  const [open, show] = useState(expanded);
  const explanation = task.details || task.verify;
  return (
    <div className={styles.item} data-done={task.done}>
      <div className={styles.row}>
        <label className={styles.check}>
          <input
            type="checkbox"
            disabled={!toggle}
            aria-label={task.text}
            checked={task.done}
            onChange={toggle}
          />
          {task.done ? <Check /> : <OpenTask />}
          {!explanation && <span>{task.text}</span>}
        </label>
        {explanation && (
          <button
            type="button"
            className={styles.expand}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => show(!open)}
          >
            <span>{task.text}</span>
            <ChevronIcon />
          </button>
        )}
      </div>
      {explanation && (
        <div id={id} className={styles.explanation} hidden={!open}>
          {task.details && <p>{task.details}</p>}
          {task.verify && (
            <div className={styles.verify}>
              <strong>How to verify</strong>
              <p>{task.verify}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TaskList({
  d,
  edit,
  full = false,
}: {
  d: HandoffDetail;
  edit?: (tasks: Tasks) => void;
  full?: boolean;
}) {
  const [filter, choose] = useState<Filter>("All");
  const mixed = d.done > 0 && d.done < d.total;
  const active = full || mixed ? filter : "All";
  const counts = { All: d.total, Remaining: d.total - d.done, Completed: d.done };
  const tasks = d.tasks.filter((t) => active === "All" || t.done === (active === "Completed"));
  if (!d.total)
    return (
      <div className={styles.empty}>
        <ChecklistIcon />
        No tasks recorded
      </div>
    );
  return (
    <section className={styles.card} aria-label="Task list">
      <div className={styles.heading}>
        <h3>
          <ChecklistIcon />
          Tasks
        </h3>
        <span className={styles.count}>
          {d.done} of {d.total}
        </span>
        {full ? (
          <span className={styles.state}>
            {d.total === d.done ? "All done" : `${d.total - d.done} remaining`}
          </span>
        ) : (
          mixed && (
            <button
              type="button"
              className={controls.button}
              onClick={() => choose(active === "All" ? "Remaining" : "All")}
            >
              {active === "All" ? "Hide completed" : "Show completed"}
            </button>
          )
        )}
      </div>
      <progress
        className={styles.meter}
        aria-label="Tasks completed"
        value={d.done}
        max={d.total}
      />
      {full && (
        <nav className={styles.filters} aria-label="Filter tasks">
          {(["All", "Remaining", "Completed"] as const).map((name) => (
            <button
              type="button"
              className={controls.button}
              aria-pressed={name === active}
              key={name}
              onClick={() => choose(name)}
            >
              {name} <span>{counts[name]}</span>
            </button>
          ))}
        </nav>
      )}
      {tasks.map((t) => (
        <Task
          key={t.id}
          task={t}
          expanded={full && !t.done}
          toggle={
            edit
              ? () => edit(d.tasks.map((u) => (u === t ? { ...t, done: !t.done } : u)))
              : undefined
          }
        />
      ))}
      {!tasks.length && (
        <p className={styles.blank}>
          {active === "Remaining" ? "All tasks completed." : "No completed tasks yet."}
        </p>
      )}
    </section>
  );
}
