'use client';
// Onglets Particuliers / Professionnels des CGV (ex-v3/pages/conditions-generales-de-vente.js).
// Les deux panneaux sont dans le HTML (indexables) ; seul le panneau choisi est visible. Le <select>
// (.chips-select) prend le relais sur mobile, où .chips est masqué. Les sauts de ligne entre
// éléments sont ceux de l'ancien HTML (extrait markdown pour les agents).
import { useRef, useState, type KeyboardEvent } from 'react';
import type { LegalView } from '../legacy';

type Panel = Extract<LegalView, { layout: 'tabs' }>['panels'][number];

export function LegalTabs({ panels }: { panels: readonly [Panel, ...Panel[]] }) {
  const [active, setActive] = useState(panels[0].id);
  const tabs = useRef(new Map<string, HTMLButtonElement>());

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const index = panels.findIndex((panel) => panel.id === active);
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const next = step ? panels[(index + step + panels.length) % panels.length] : undefined;
    if (!next) return;
    event.preventDefault();
    setActive(next.id);
    tabs.current.get(next.id)?.focus();
  }

  return (
    <>
      <div className="chips" role="tablist" aria-label="Type de client" onKeyDown={onKeyDown}>
        {panels.map((panel) => {
          const on = panel.id === active;
          return [
            '\n',
            <button
              key={panel.id}
              ref={(button) => { if (button) tabs.current.set(panel.id, button); else tabs.current.delete(panel.id); }}
              className={on ? 'chip is-active' : 'chip'}
              role="tab"
              id={'tab-' + panel.id}
              aria-controls={'panel-' + panel.id}
              aria-selected={on}
              tabIndex={on ? undefined : -1}
              onClick={() => setActive(panel.id)}
            >
              {panel.label}
            </button>,
          ];
        })}
      </div>
      <select className="chips-select" data-legal-select="" aria-label="Type de client" value={active} onChange={(event) => setActive(event.currentTarget.value)}>
        {panels.map((panel) => ['\n', <option key={panel.id} value={panel.id}>{panel.label}</option>])}
      </select>
      {panels.map((panel) => [
        '\n',
        <section
          key={panel.id}
          className="prose"
          role="tabpanel"
          id={'panel-' + panel.id}
          aria-labelledby={'tab-' + panel.id}
          hidden={panel.id !== active}
          dangerouslySetInnerHTML={{ __html: '\n' + panel.html + '\n' }}
        />,
      ])}
    </>
  );
}
