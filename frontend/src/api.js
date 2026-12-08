const API_BASE_URL = import.meta.env.VITE_API_URL || "";

export const getToken = () => localStorage.getItem("fw_token");

export const setSession = (t) => localStorage.setItem("fw_token", t);

export const clearSession = () => localStorage.removeItem("fw_token");

async function raw(path, opts = {}) {
  const res = await fetch(`${API_BASE_URL}/api${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(getToken()
        ? { Authorization: "Bearer " + getToken() }
        : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  if (res.status === 401 && getToken()) {
    clearSession();
    window.location.reload();
  }

  return res;
}

async function call(path, opts = {}) {
  let res;

  try {
    res = await raw(path, opts);
  } catch (error) {
    throw new Error("Cannot reach the backend. Please check your connection.");
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || data.reply || "Something went wrong");
  }

  return data;
}

export const api = {
  get: (p) => call(p),

  post: (p, body) => call(p, { method: "POST", body }),

  put: (p, body) => call(p, { method: "PUT", body }),

  del: (p) => call(p, { method: "DELETE" }),

  async pdf(month) {
    const res = await raw("/reports/monthly/pdf?month=" + month);

    if (!res.ok) {
      throw new Error("Could not create the PDF");
    }

    const url = URL.createObjectURL(await res.blob());

    const a = document.createElement("a");
    a.href = url;
    a.download = `FinWise-${month}.pdf`;
    a.click();

    URL.revokeObjectURL(url);
  },
};