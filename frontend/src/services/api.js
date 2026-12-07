import axios from "axios";

// Local development uses localhost. In Vercel, set VITE_API_BASE_URL to
// your deployed Render API URL (for example: https://smartinvoice-api.onrender.com).
const configuredBaseURL = import.meta.env.VITE_API_BASE_URL;
const baseURL = (configuredBaseURL || "http://127.0.0.1:8000").replace(/\/$/, "");

const api = axios.create({
  baseURL,
  timeout: 120000,
  headers: {
    Accept: "application/json",
  },
});

export const getVendors = async () => {
  const response = await api.get("/vendors");
  return response.data;
};

export const uploadInvoice = async (vendorId, invoiceNumber, file) => {
  const formData = new FormData();

  // Leave vendor_id out for a new/unregistered vendor. The backend should
  // accept vendor_id as optional and store null until the vendor is linked.
  if (vendorId && vendorId !== "new") {
    formData.append("vendor_id", String(vendorId));
  }

  formData.append("invoice_number", invoiceNumber);
  formData.append("file", file);

  const response = await api.post("/invoices/upload", formData);
  return response.data;
};

export const extractInvoice = async (invoiceId) => {
  const response = await api.post(`/invoices/${invoiceId}/extract`);
  return response.data;
};

export const analyzeInvoice = async (invoiceId) => {
  const response = await api.post(`/invoices/${invoiceId}/analyze`);
  return response.data;
};

export const verifyInvoice = async (invoiceId) => {
  const response = await api.post(`/invoices/${invoiceId}/verify`);
  return response.data;
};

export const getInvoiceDetails = async (invoiceId) => {
  const response = await api.get(`/invoices/${invoiceId}`);
  return response.data;
};

export const approveInvoice = async (invoiceId, reviewer, comments) => {
  const response = await api.post(`/invoices/${invoiceId}/approve`, {
    reviewer,
    comments,
  });
  return response.data;
};

export const rejectInvoice = async (invoiceId, reviewer, reason) => {
  const response = await api.post(`/invoices/${invoiceId}/reject`, {
    reviewer,
    reason,
  });
  return response.data;
};

export const getInvoices = async () => {
  const response = await api.get("/invoices/");
  return response.data;
};

export const getInvoiceAuditLogs = async (invoiceId) => {
  const response = await api.get(`/invoices/${invoiceId}/audit-logs`);
  return response.data;
};

export default api;


export const createVendor = async (vendorData) => {
  const response = await api.post("/vendors/", vendorData);
  return response.data;
};
