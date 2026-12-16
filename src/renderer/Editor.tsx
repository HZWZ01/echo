import type { Span } from '../shared/anchors';
import { forwardRef, useLayoutEffect, useImperativeHandle, useRef } from 'react';
import { type Text, type ChangeSet, Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, type DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';

export interface EditorHandle {
  view: EditorView | null;
  highlight(ranges: Span[]): void;
  clearHighlight(): void;
  focus(): void;
}

interface Props {
  docKey: string;
  hint: string;
  initial: string;
  onChange: (text: Text, cursor: number, changes: ChangeSet) => void;
  onCursor: (cursor: number) => void;
  onGeometry: () => void;
}

const setHighlight = StateEffect.define<Span[]>();
const highlightMark = Decoration.mark({ class: 'cm-echo-anchor' });
const highlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setHighlight)) {
        deco = Decoration.set(e.value.map(r => highlightMark.range(r.from, r.to)), true);
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * A plain-text writing surface. The editor owns its state; React never re-renders it
 * on keystrokes, so typing stays smooth regardless of what the rest of the app does.
 */
export const Editor = forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  // Tear down observers and pending measurements before React detaches the editor DOM.
  const currentHint = useRef(props.hint);
  const hint = useRef(new Compartment()).current;
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const cb = useRef(props);
  cb.current = props;

  useLayoutEffect(() => {
    currentHint.current = props.hint;
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: props.initial,
        selection: { anchor: props.initial.length },
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          hint.of(placeholder(props.hint)),
          highlightField,
          EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', 'aria-label': 'Writing' }),
          EditorView.updateListener.of((u) => {
            const cursor = u.state.selection.main.head;
            if (u.docChanged) cb.current.onChange(u.state.doc, cursor, u.changes);
            else if (u.selectionSet) cb.current.onCursor(cursor);
            if (u.geometryChanged || u.docChanged || u.viewportChanged) cb.current.onGeometry();
          }),
        ],
      }),
    });
    // Local font subsets can arrive after CodeMirror has measured fallback glyphs.
    const remeasure = () => {
      view.requestMeasure();
      cb.current.onGeometry();
    };
    document.fonts.addEventListener('loadingdone', remeasure);
    window.addEventListener('resize', remeasure);
    viewRef.current = view;
    view.focus();
    return () => {
      document.fonts.removeEventListener('loadingdone', remeasure);
      window.removeEventListener('resize', remeasure);
      view.destroy();
      viewRef.current = null;
    };
    // a new document gets a fresh editor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.docKey]);

  useLayoutEffect(() => {
    if (currentHint.current === props.hint) return;
    currentHint.current = props.hint;
    viewRef.current?.dispatch({ effects: hint.reconfigure(placeholder(props.hint)) });
  }, [props.hint, hint]);

  useImperativeHandle(ref, () => ({
    get view() {
      return viewRef.current;
    },
    highlight(ranges) {
      viewRef.current?.dispatch({ effects: setHighlight.of(ranges) });
    },
    clearHighlight() {
      viewRef.current?.dispatch({ effects: setHighlight.of([]) });
    },
    focus() {
      viewRef.current?.focus();
    },
  }));

  return <div className="editor-host" ref={host} />;
});
