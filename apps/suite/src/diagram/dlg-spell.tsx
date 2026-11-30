import { useSyncExternalStore } from 'react';
import { applyFixToText } from '../spell';
import { PlacesSpellDialog } from '../spell/PlacesSpellDialog';
import type { DiagramCtl } from './ctl';
import { misspelled } from './spelling';

/**
 * Spelling of the whole diagram (F7), as in Visio: goes through the text of the shapes, the lines and the lanes of
 * every page and offers to change, skip or add to the dictionary.
 */
export function DiagramSpellDialog({ ctl, onClose }: { ctl: DiagramCtl; onClose: () => void }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  return (
    <PlacesSpellDialog
      id="dg-sp"
      version={ctl.diagram}
      find={(ctx) => misspelled(ctl.diagram, ctx).map((m) => ({ ...m, where: m.pageName, context: m.text }))}
      show={(place) => {
        if (ctl.pageId !== place.pageId) ctl.goToPage(place.pageId);
        if (place.kind === 'connector') ctl.setSelection([], [place.id]);
        else ctl.setSelection([place.id]);
        ctl.revealItem(place.id);
      }}
      change={(places, text) => ctl.rewriteTexts(places.map((f) => ({ place: f, from: f.issue.from, to: f.issue.to, text })), applyFixToText)}
      onClose={onClose}
    />
  );
}
