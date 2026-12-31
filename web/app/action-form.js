"use client";
import { Component, useState } from "react";
import Form from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";

// Widgets for what a plain form can't do, by the name a game gives in `ui`
// ("ui:widget"). A widget is named after what it does, never after a game.
const widgets = {};

// A game may ask for a widget that this board doesn't have. That must not take
// the rest of the board down.
class Guard extends Component {
  state = { problem: null };
  static getDerivedStateFromError(e) { return { problem: e.message }; }
  render() {
    return this.state.problem ? <div className="uniterr" role="alert">The board can&apos;t draw this form: {this.state.problem}</div> : this.props.children;
  }
}

// The form of one action, drawn from its JSON Schema. `values` is what the game
// gives as the present state; without it, the schema's defaults count.
export default function ActionForm({ action, values, disabled, onSend, onClose }) {
  const [data, setData] = useState(values);    // the board is read again every few seconds; what you typed stays
  return (
    <Guard>
      <Form className="actionform" schema={action.input} uiSchema={action.ui || {}} formData={data} validator={validator} widgets={widgets}
        disabled={disabled} showErrorList={false} idPrefix={`do-${action.id}`} onChange={e => setData(e.formData)} onSubmit={e => onSend(e.formData)}>
        <div className="btnrow">
          <button type="submit" className="btn action" disabled={disabled}>{action.title || action.id}</button>
          <button type="button" className="btn ghost" onClick={onClose}>CANCEL</button>
        </div>
      </Form>
    </Guard>
  );
}
