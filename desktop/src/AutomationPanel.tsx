import { useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CalendarClock, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import catalog from "./local-ai-models.json";
import { isPortableDesktop } from "./services/hardware";
import {
  actionLabel,
  DAY_NAMES,
  newRule,
  ruleProblem,
  scheduleSummary,
  type AutomationAction,
  type AutomationRule,
} from "./services/automation";

// Monday first, so the week reads the way people write it.
const dayOrder = [1, 2, 3, 4, 5, 6, 0];

function newRuleId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

interface AutomationPanelProps {
  rules: AutomationRule[];
  /** The rule whose window is open right now, if any. */
  activeRuleId: string | null;
  onChange: (rules: AutomationRule[]) => void;
}

/** Schedules: a window opens and Volcore starts the chosen workload; it closes and Volcore stops what it started. */
export function AutomationPanel({ rules, activeRuleId, onChange }: AutomationPanelProps) {
  const [editing, setEditing] = useState<{ rule: AutomationRule; isNew: boolean } | null>(null);
  const onCount = rules.filter((rule) => rule.enabled).length;

  const save = (rule: AutomationRule) => {
    if (!editing) return;
    onChange(editing.isNew ? [...rules, rule] : rules.map((existing) => (existing.id === rule.id ? rule : existing)));
    setEditing(null);
  };

  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (target < 0 || target >= rules.length) return;
    const next = [...rules];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const setEnabled = (id: string, enabled: boolean) => {
    onChange(rules.map((rule) => (rule.id === id ? { ...rule, enabled } : rule)));
  };

  const remove = (rule: AutomationRule) => {
    if (window.confirm("Delete this schedule?")) onChange(rules.filter((existing) => existing.id !== rule.id));
  };

  return (
    <section className="panel settings-panel">
      <div className="panel-title">
        <span className="panel-title-icon"><CalendarClock size={16} /></span>
        <h3>Schedules</h3>
        <span className="panel-detail">{onCount === 0 ? "None on" : `${onCount} on`}</span>
      </div>
      <p className="settings-note">
        A schedule starts its workload when its window opens and stops it when the window closes. Your own Start and Stop still work in between.
        Volcore Host has to be open for schedules to run. When windows overlap, the schedule higher in the list wins.
      </p>

      {rules.length === 0 && !editing && <p className="settings-note">No schedules yet.</p>}
      {rules.length > 0 && (
        <ul className="schedule-list">
          {rules.map((rule, index) => (
            <li key={rule.id} className={rule.enabled ? "schedule-row" : "schedule-row off"}>
              <div>
                <strong>{actionLabel(rule.action)}</strong>
                <small>
                  {scheduleSummary(rule)}
                  {rule.action === "local-ai" ? ` · ${rule.model} ${rule.quant}` : ""}
                </small>
              </div>
              {rule.enabled && activeRuleId === rule.id && <span className="schedule-live">Window open</span>}
              <input
                type="checkbox"
                checked={rule.enabled}
                onChange={(event) => setEnabled(rule.id, event.target.checked)}
                aria-label={`Turn on schedule: ${actionLabel(rule.action)}`}
                title={rule.enabled ? "Turn off" : "Turn on"}
              />
              <button className="icon-button" type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move up" title="Higher priority">
                <ArrowUp size={15} />
              </button>
              <button className="icon-button" type="button" onClick={() => move(index, 1)} disabled={index === rules.length - 1} aria-label="Move down" title="Lower priority">
                <ArrowDown size={15} />
              </button>
              <button className="icon-button" type="button" onClick={() => setEditing({ rule, isNew: false })} aria-label="Edit schedule" title="Edit">
                <Pencil size={15} />
              </button>
              <button className="icon-button" type="button" onClick={() => remove(rule)} aria-label="Delete schedule" title="Delete">
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <ScheduleForm key={editing.rule.id} initial={editing.rule} isNew={editing.isNew} onSave={save} onCancel={() => setEditing(null)} />
      ) : (
        <div className="panel-actions">
          <button className="outline-button" type="button" onClick={() => {
            const rule = newRule(newRuleId());
            setEditing({ rule: isPortableDesktop() ? { ...rule, action: "local-ai" } : rule, isNew: true });
          }}>
            <Plus size={14} /> Add schedule
          </button>
        </div>
      )}
    </section>
  );
}

function ScheduleForm({ initial, isNew, onSave, onCancel }: { initial: AutomationRule; isNew: boolean; onSave: (rule: AutomationRule) => void; onCancel: () => void }) {
  const [rule, setRule] = useState(initial);
  const problem = ruleProblem(rule);
  const variants = catalog.find((entry) => entry.name === rule.model)?.variants ?? [];
  const update = (patch: Partial<AutomationRule>) => setRule((current) => ({ ...current, ...patch }));
  const toggleDay = (day: number) => {
    update({ days: rule.days.includes(day) ? rule.days.filter((existing) => existing !== day) : [...rule.days, day] });
  };

  return (
    <form
      className="schedule-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem) onSave(rule);
      }}
    >
      <div className="local-ai-fields">
        <label className={rule.action === "local-ai" ? "local-ai-wide" : undefined}>
          What runs
          <select value={rule.action} onChange={(event) => update({ action: event.target.value as AutomationAction })}>
            {!isPortableDesktop() && <option value="marketplace">Share GPU to the marketplace</option>}
            <option value="local-ai">Work on swarm tasks with local AI</option>
          </select>
        </label>
        {rule.action === "local-ai" && (
          <>
            <label>
              Model
              <select
                value={rule.model}
                onChange={(event) => {
                  const picked = catalog.find((entry) => entry.name === event.target.value);
                  update({ model: event.target.value, quant: picked?.variants[0].quant ?? rule.quant });
                }}
              >
                {catalog.map((entry) => <option key={entry.name}>{entry.name}</option>)}
              </select>
            </label>
            <label>
              Quantization
              <select value={rule.quant} onChange={(event) => update({ quant: event.target.value })}>
                {variants.map((variant) => <option key={variant.quant}>{variant.quant}</option>)}
              </select>
            </label>
          </>
        )}
      </div>

      <div>
        <span className="schedule-caption">Days the window opens</span>
        <div className="schedule-days" role="group" aria-label="Days the window opens">
          {dayOrder.map((day) => {
            const on = rule.days.includes(day);
            return (
              <button key={day} type="button" className={on ? "active" : undefined} aria-pressed={on} onClick={() => toggleDay(day)}>
                {DAY_NAMES[day]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="local-ai-fields">
        <label>
          Starts
          <input type="time" value={rule.start} onChange={(event) => update({ start: event.target.value })} />
        </label>
        <label>
          Ends
          <input type="time" value={rule.end} onChange={(event) => update({ end: event.target.value })} />
        </label>
        <label>
          Only after the computer is idle for (minutes)
          <input type="number" min={0} max={1440} step={1} value={rule.idleMinutes} onChange={(event) => update({ idleMinutes: Number(event.target.value) })} />
        </label>
      </div>
      <p className="settings-note">An end time before the start time runs past midnight. {isPortableDesktop() && /Linux/i.test(navigator.userAgent) ? "On Linux, use 0 idle minutes so the schedule can start." : "Use 0 idle minutes to start straight away."}</p>

      {problem && <p className="warning-note"><AlertTriangle size={15} /> {problem}</p>}
      <div className="panel-actions">
        <button className="primary-button" type="submit" disabled={problem !== null}>
          <Check size={15} /> {isNew ? "Add schedule" : "Save schedule"}
        </button>
        <button className="outline-button" type="button" onClick={onCancel}>
          <X size={14} /> Cancel
        </button>
      </div>
    </form>
  );
}
