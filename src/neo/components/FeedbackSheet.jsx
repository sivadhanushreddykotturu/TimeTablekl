import React, { useState } from "react";
import { NeoModal } from "../Shell.jsx";
import { NeoField, NeoSelect, NeoButton } from "../NeoKit.jsx";
import Toast from "../../components/Toast.jsx";
import { getCredentials } from "../../../utils/storage.js";

const FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdaATurLdf2plEOpdDZNVAm4U8Ws7WLv4uu9LwmRBQM5LAUzg/formResponse";

/** The "Send feedback" sheet, used from Profile and from an announcement. Sends to the team's Google Form. */
export default function FeedbackSheet({ open, onClose }) {
  const [type, setType] = useState("Bug/Issue");
  const [description, setDescription] = useState("");
  const [contact, setContact] = useState("");
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState({ show: false, message: "", type: "success" });
  const say = (message, kind = "error") => setToast({ show: true, message, type: kind });

  const submit = async (event) => {
    event.preventDefault();
    if (!navigator.onLine) return say("You are offline. Connect to send feedback.");
    if (!description.trim()) return say("Description cannot be empty.");

    setSending(true);
    const username = getCredentials()?.username;
    const form = new FormData();
    form.append("entry.1620430637", type);
    form.append("entry.1057660527", description);
    form.append("entry.1959359017", username ? `${contact}:${username}` : contact);

    try {
      await fetch(FORM_URL, { method: "POST", mode: "no-cors", body: form });
      onClose();
      setDescription("");
      setContact("");
      setType("Bug/Issue");
      say("Feedback sent. Thank you!", "success");
    } catch (error) {
      console.error("Error submitting feedback:", error);
      say("Failed to send feedback. Try again.");
    } finally {
      setSending(false);
    }
    return undefined;
  };

  return (
    <>
      <NeoModal open={open} title="Send feedback" onClose={onClose}>
        <form onSubmit={submit}>
          <NeoSelect id="np-fb-type" label="What is this about?" value={type} onChange={(e) => setType(e.target.value)}>
            <option>Bug/Issue</option>
            <option>Suggestion/Idea</option>
            <option>Other</option>
          </NeoSelect>

          <div className="np-field">
            <div className="np-field__head">
              <label className="np-field__label" htmlFor="np-fb-desc">Describe it</label>
            </div>
            <textarea
              id="np-fb-desc"
              className="np-field__input"
              rows="5"
              placeholder="Your feedback…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              style={{ resize: "vertical" }}
            />
          </div>

          <NeoField id="np-fb-contact" label="Contact" placeholder="Email or phone" value={contact} required onChange={(e) => setContact(e.target.value)} />

          <NeoButton loading={sending} loadingText="Sending…">
            Submit feedback
          </NeoButton>
        </form>
      </NeoModal>
      <Toast show={toast.show} message={toast.message} type={toast.type} onClose={() => setToast((prev) => ({ ...prev, show: false }))} />
    </>
  );
}
