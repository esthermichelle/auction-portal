import React, { useState } from "react";
import { getErrorMessage } from "../../api/client.js";

const fields = [
  {
    name: "fname",
    label: "First name",
    maxLength: 100,
  },
  {
    name: "minit",
    label: "Middle initial (optional)",
    maxLength: 10,
    optional: true,
  },
  {
    name: "lname",
    label: "Last name",
    maxLength: 100,
  },
  {
    name: "email",
    label: "Email",
    type: "email",
    maxLength: 254,
  },
  {
    name: "username",
    label: "Username",
    minLength: 3,
    maxLength: 50,
  },
  {
    name: "password",
    label: "Password",
    type: "password",
    minLength: 12,
    maxLength: 128,
    autoComplete: "new-password",
    placeholder: "At least 12 characters",
  },
  {
    name: "nationalId",
    label: "National ID",
    pattern: "[0-9]{14}",
    inputMode: "numeric",
    maxLength: 14,
    placeholder: "14 digits",
  },
  {
    name: "department",
    label: "Department",
    maxLength: 150,
  },
  {
    name: "employeeCode",
    label: "Employee code",
    maxLength: 50,
  },
];

export function CreateSellerForm({ onCreate, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();

    if (busy) return;

    const data = new FormData(event.currentTarget);

    const read = (name) =>
      String(data.get(name) ?? "").trim();

    const payload = {
      fname: read("fname"),
      minit: read("minit") || null,
      lname: read("lname"),
      email: read("email").toLowerCase(),
      username: read("username"),
      nationalId: read("nationalId"),
      department: read("department"),
      employeeCode: read("employeeCode"),
      password: String(data.get("password") ?? ""),
      reason: read("reason") || null,
    };

    setBusy(true);
    setError("");

    try {
      await onCreate(payload);
    } catch (err) {
      setError(
        getErrorMessage(err, "Unable to create seller account."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="session-card create-seller-form">
      <h3>Create seller account</h3>

      <form onSubmit={handleSubmit} autoComplete="off">
        <div className="seller-form-grid">
          {fields.map(({ label, optional, ...field }) => (
            <label
              key={field.name}
              className="seller-form-field"
            >
              <span>{label}</span>

              <input
                className="seller-form-input"
                type="text"
                required={!optional}
                disabled={busy}
                {...field}
              />
            </label>
          ))}

          <label className="seller-form-field seller-form-full">
            <span>Reason (optional)</span>

            <textarea
              className="seller-form-textarea"
              name="reason"
              maxLength={500}
              rows={2}
              disabled={busy}
              placeholder="Reason for creating this account"
            />
          </label>
        </div>

        {error && (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        )}

        <div className="seller-form-actions">
          <button
            type="button"
            className="btn btn--outline"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>

          <button
            type="submit"
            className="btn btn--primary"
            disabled={busy}
          >
            {busy ? "Creating account…" : "Create Seller"}
          </button>
        </div>
      </form>
    </article>
  );
}