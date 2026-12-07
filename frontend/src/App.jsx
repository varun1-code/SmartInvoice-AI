
import { useEffect, useRef, useState } from "react";

import {
  FileCheck2,
  UploadCloud,
  FileText,
  ShieldCheck,
  Sparkles,
  X,
  ArrowRight,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Building2,
  Receipt,
  RotateCcw,
  ClipboardCheck,
  Ban,
} from "lucide-react";

import {
  getVendors,
  getInvoices,
  getInvoiceAuditLogs,
  uploadInvoice,
  extractInvoice,
  analyzeInvoice,
  verifyInvoice,
  getInvoiceDetails,
  approveInvoice,
  rejectInvoice,
  createVendor,
} from "./services/api";

function getApiErrorMessage(error, fallback = "Something went wrong. Please try again.") {
  const detail = error?.response?.data?.detail;

  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object") {
    if (typeof detail.message === "string") return detail.message;
    if (Array.isArray(detail)) {
      return detail.map((item) => item.msg || JSON.stringify(item)).join("; ");
    }
    return JSON.stringify(detail);
  }

  return error?.message || fallback;
}

function App() {
  const fileInputRef = useRef(null);

  // Upload states
  const [selectedFile, setSelectedFile] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [invoiceListError, setInvoiceListError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [view, setView] = useState("dashboard");
  const [vendorId, setVendorId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");

  // Vendor management states
  const [vendorForm, setVendorForm] = useState({
    name: "",
    gstin: "",
    email: "",
    address: "",
  });
  const [savingVendor, setSavingVendor] = useState(false);
  const [vendorMessage, setVendorMessage] = useState(null);
  const [vendorSearch, setVendorSearch] = useState("");

  // Processing states
  const [loadingVendors, setLoadingVendors] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [processingStep, setProcessingStep] = useState("");

  // Invoice result states
  const [invoiceDetails, setInvoiceDetails] = useState(null);
  const [verificationSummary, setVerificationSummary] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);
  const [auditLogError, setAuditLogError] = useState("");

  // Human review states
  const [reviewer, setReviewer] = useState("");
  const [comments, setComments] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewMessage, setReviewMessage] = useState(null);

  // General states
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  // Load invoices for the dashboard
  const fetchInvoices = async () => {
    try {
      setInvoiceListError("");
      const data = await getInvoices();
      setInvoices(data);
    } catch (err) {
      setInvoiceListError(
        getApiErrorMessage(err, "Unable to load invoices. Please check the backend.")
      );
    } finally {
      setLoadingInvoices(false);
    }
  };

  useEffect(() => {
    fetchInvoices();
  }, []);

  // Load vendors
  useEffect(() => {
    const fetchVendors = async () => {
      try {
        const data = await getVendors();
        setVendors(data);
      } catch (err) {
        setError(
          getApiErrorMessage(err, "Unable to load vendors. Please check the backend.")
        );
      } finally {
        setLoadingVendors(false);
      }
    };

    fetchVendors();
  }, []);

  // File validation
  const handleFile = (file) => {
    if (!file) return;

    setError("");
    setInvoiceDetails(null);
    setVerificationSummary(null);
    setReviewMessage(null);

    if (file.type !== "application/pdf") {
      setError("Currently, only PDF invoices are supported.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError("File size must be less than 10 MB.");
      return;
    }

    setSelectedFile(file);
  };

  // Drag and drop
  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);

    if (uploading) return;

    handleFile(event.dataTransfer.files[0]);
  };

  // Complete AI processing workflow
  const handleProcess = async () => {
    if (vendorId === "" || !invoiceNumber.trim() || !selectedFile) {
      setError("Please choose a registered or unregistered vendor, enter an invoice number and upload a PDF.");
      return;
    }

    setUploading(true);
    setError("");
    setInvoiceDetails(null);
    setVerificationSummary(null);
    setReviewMessage(null);

    let uploadedInvoiceId = null;

    try {
      setProcessingStep("Uploading invoice...");

      const uploadResult = await uploadInvoice(
        vendorId,
        invoiceNumber.trim(),
        selectedFile
      );

      uploadedInvoiceId = uploadResult.invoice_id;

      setProcessingStep("Extracting PDF text...");

      await extractInvoice(uploadedInvoiceId);

      setProcessingStep("Analyzing invoice using Gemini AI...");

      await analyzeInvoice(uploadedInvoiceId);

      setProcessingStep("Running automated verification...");

      const verification = await verifyInvoice(uploadedInvoiceId);

      setVerificationSummary(verification.summary);

      setProcessingStep("Preparing invoice review...");

      const details = await getInvoiceDetails(uploadedInvoiceId);

      setInvoiceDetails(details);
      await fetchAuditLogs(uploadedInvoiceId);
      setView("detail");
      await fetchInvoices();
      setSelectedFile(null);
      setInvoiceNumber("");
      setProcessingStep("Invoice processing completed.");

    } catch (err) {
      const message =
        getApiErrorMessage(err, "Invoice processing failed.");

      setError(
        uploadedInvoiceId
          ? `Invoice ${uploadedInvoiceId} was uploaded, but processing failed: ${message}`
          : message
      );

      setProcessingStep("");
    } finally {
      setUploading(false);
    }
  };

  // Create a vendor and refresh the vendor list
  const handleCreateVendor = async (event) => {
    event.preventDefault();
    setVendorMessage(null);

    const name = vendorForm.name.trim();
    const gstin = vendorForm.gstin.trim().toUpperCase();
    const email = vendorForm.email.trim();

    if (!name) {
      setVendorMessage({ type: "error", text: "Vendor name is required." });
      return;
    }

    if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
      setVendorMessage({ type: "error", text: "Please enter a valid 15-character GSTIN." });
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setVendorMessage({ type: "error", text: "Please enter a valid email address." });
      return;
    }

    setSavingVendor(true);
    try {
      await createVendor({
        name,
        gstin: gstin || null,
        email: email || null,
        address: vendorForm.address.trim() || null,
      });

      const updatedVendors = await getVendors();
      setVendors(updatedVendors);
      setVendorForm({ name: "", gstin: "", email: "", address: "" });
      setVendorMessage({ type: "success", text: "Vendor created successfully." });
    } catch (err) {
      setVendorMessage({
        type: "error",
        text: getApiErrorMessage(err, "Unable to create vendor."),
      });
    } finally {
      setSavingVendor(false);
    }
  };

  // Load audit history for the selected invoice
  const fetchAuditLogs = async (invoiceId) => {
    if (!invoiceId) return;

    setLoadingAuditLogs(true);
    setAuditLogError("");

    try {
      const data = await getInvoiceAuditLogs(invoiceId);
      setAuditLogs(data);
    } catch (err) {
      setAuditLogError(
        getApiErrorMessage(err, "Unable to load audit history.")
      );
      setAuditLogs([]);
    } finally {
      setLoadingAuditLogs(false);
    }
  };

  // Human approval
  const handleApprove = async () => {
    if (!invoiceDetails || !reviewer.trim()) {
      setReviewMessage({
        type: "error",
        text: "Please enter the reviewer's name.",
      });
      return;
    }

    const confirmed = window.confirm(
      "Are you sure you want to approve this invoice?"
    );

    if (!confirmed) return;

    setReviewLoading(true);
    setReviewMessage(null);

    try {
      const result = await approveInvoice(
        invoiceDetails.invoice_id,
        reviewer.trim(),
        comments.trim() || null
      );

      setInvoiceDetails((previous) => ({
        ...previous,
        status: result.status,
      }));
      await fetchInvoices();
      await fetchAuditLogs(invoiceDetails.invoice_id);

      setReviewMessage({
        type: "success",
        text: "Invoice approved successfully. The decision has been recorded.",
      });

    } catch (err) {
      setReviewMessage({
        type: "error",
        text: getApiErrorMessage(err, "Unable to approve invoice."),
      });
    } finally {
      setReviewLoading(false);
    }
  };

  // Human rejection
  const handleReject = async () => {
    if (!invoiceDetails || !reviewer.trim()) {
      setReviewMessage({
        type: "error",
        text: "Please enter the reviewer's name.",
      });
      return;
    }

    if (rejectionReason.trim().length < 5) {
      setReviewMessage({
        type: "error",
        text: "Please provide a rejection reason of at least 5 characters.",
      });
      return;
    }

    const confirmed = window.confirm(
      "Are you sure you want to reject this invoice?"
    );

    if (!confirmed) return;

    setReviewLoading(true);
    setReviewMessage(null);

    try {
      const result = await rejectInvoice(
        invoiceDetails.invoice_id,
        reviewer.trim(),
        rejectionReason.trim()
      );

      setInvoiceDetails((previous) => ({
        ...previous,
        status: result.status,
      }));
      await fetchInvoices();
      await fetchAuditLogs(invoiceDetails.invoice_id);

      setReviewMessage({
        type: "success",
        text: "Invoice rejected successfully. The decision has been recorded.",
      });

    } catch (err) {
      setReviewMessage({
        type: "error",
        text: getApiErrorMessage(err, "Unable to reject invoice."),
      });
    } finally {
      setReviewLoading(false);
    }
  };

  // Reset application
  const handleReset = () => {
    setSelectedFile(null);
    setInvoiceNumber("");
    setVendorId("");
    setInvoiceDetails(null);
    setVerificationSummary(null);
    setAuditLogs([]);
    setAuditLogError("");
    setReviewer("");
    setComments("");
    setRejectionReason("");
    setReviewMessage(null);
    setError("");
    setProcessingStep("");
    setView("dashboard");
    fetchInvoices();
  };

  // Open an invoice from the dashboard
  const handleOpenInvoice = async (invoiceId) => {
    try {
      setError("");
      const details = await getInvoiceDetails(invoiceId);
      setInvoiceDetails(details);
      setVerificationSummary(null);
      setReviewMessage(null);
      setView("detail");
    } catch (err) {
      setInvoiceListError(
        getApiErrorMessage(err, "Unable to load invoice details.")
      );
    }
  };

  // Currency formatting
  const formatCurrency = (value, currency = invoiceDetails?.currency || "INR") => {
    if (value === null || value === undefined) return "—";

    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
    }).format(Number(value));
  };

  // Verification colors
  const statusColor = (status) => {
    if (status === "passed") {
      return "bg-green-50 text-green-700 border-green-200";
    }

    if (status === "failed") {
      return "bg-red-50 text-red-700 border-red-200";
    }

    return "bg-yellow-50 text-yellow-700 border-yellow-200";
  };

  const canReview =
    invoiceDetails &&
    ["verified", "needs_review"].includes(invoiceDetails.status);

  const isFinalStatus =
    invoiceDetails &&
    ["approved", "rejected"].includes(invoiceDetails.status);

  const invoiceCount = invoices.length;
  const countByStatus = (status) => invoices.filter((invoice) => invoice.status === status).length;
  const filteredInvoices = invoices.filter((invoice) => {
    const search = searchTerm.trim().toLowerCase();
    const matchesSearch = !search ||
      String(invoice.invoice_number || "").toLowerCase().includes(search) ||
      String(invoice.extracted_invoice_number || "").toLowerCase().includes(search) ||
      String(invoice.vendor_name || "").toLowerCase().includes(search);
    const matchesStatus = statusFilter === "all" || invoice.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const dashboardStatusClass = (status) => ({
    approved: "bg-green-100 text-green-700",
    rejected: "bg-red-100 text-red-700",
    needs_review: "bg-amber-100 text-amber-800",
    verified: "bg-emerald-100 text-emerald-700",
    uploaded: "bg-gray-100 text-gray-700",
    text_extracted: "bg-blue-100 text-blue-700",
    analyzed: "bg-purple-100 text-purple-700",
  }[status] || "bg-gray-100 text-gray-700");

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#172033]">

      {/* Navigation */}
      <nav className="flex items-center justify-between px-6 md:px-16 py-5 bg-white border-b border-gray-100">
        <div className="flex items-center gap-3">
          <div className="bg-[#19345B] p-2.5 rounded-xl">
            <FileCheck2 className="text-white" size={24} />
          </div>

          <div>
            <h1 className="text-xl font-bold tracking-tight">
              SmartInvoice <span className="text-blue-600">AI</span>
            </h1>
            <p className="text-xs text-gray-500">
              Intelligent Invoice Processing
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => { setInvoiceDetails(null); setView("dashboard"); fetchInvoices(); }}
            className={`text-sm font-medium px-3 py-2 rounded-lg ${view === "dashboard" ? "bg-gray-100" : "hover:bg-gray-100"}`}
          >Dashboard</button>
          <button
            onClick={() => { setInvoiceDetails(null); setView("vendors"); setVendorMessage(null); getVendors().then(setVendors).catch((err) => setVendorMessage({ type: "error", text: getApiErrorMessage(err, "Unable to load vendors.") })); }}
            className={`text-sm font-medium px-3 py-2 rounded-lg ${view === "vendors" ? "bg-gray-100" : "hover:bg-gray-100"}`}
          >Vendors</button>
          <button
            onClick={() => { setInvoiceDetails(null); setView("upload"); setError(""); setReviewMessage(null); }}
            className="text-sm font-semibold px-4 py-2 rounded-lg bg-[#19345B] text-white hover:bg-blue-800"
          >+ Upload invoice</button>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-sm text-gray-500">
          <ShieldCheck size={17} className="text-green-600" />
          Secure document processing
        </div>
      </nav>

      <main className="max-w-5xl mx-auto px-5 py-12 md:py-16">

        {/* Welcome */}
        <section className="text-center mb-10">
          <div className="inline-flex items-center gap-2 bg-blue-50 text-blue-700 px-4 py-2 rounded-full text-sm font-medium mb-6">
            <Sparkles size={16} />
            AI-powered invoice intelligence
          </div>

          <h2 className="text-4xl md:text-5xl font-bold tracking-tight leading-tight">
            Invoice processing,
            <br />
            <span className="text-blue-600">made smarter.</span>
          </h2>

          <p className="text-gray-500 mt-5 max-w-xl mx-auto leading-7">
            Upload your invoice and let AI extract important details,
            verify calculations and identify potential errors.
            Review everything before approving payments.
          </p>
        </section>

        {/* Invoice dashboard */}
        {view === "dashboard" && !invoiceDetails && (
          <section className="space-y-7">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
              <div>
                <h3 className="text-2xl font-bold">Invoice dashboard</h3>
                <p className="text-sm text-gray-500 mt-1">Monitor invoice processing and review decisions.</p>
              </div>
              <button onClick={fetchInvoices} className="self-start sm:self-auto border bg-white rounded-lg px-4 py-2 text-sm hover:bg-gray-50">Refresh data</button>
            </div>

            {invoiceListError && <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-red-700 text-sm">{invoiceListError}</div>}

            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {[
                { label: "Total invoices", value: invoiceCount, tone: "text-slate-900" },
                { label: "Needs review", value: countByStatus("needs_review"), tone: "text-amber-700" },
                { label: "Approved", value: countByStatus("approved"), tone: "text-green-700" },
                { label: "Rejected", value: countByStatus("rejected"), tone: "text-red-700" },
                { label: "Uploaded", value: countByStatus("uploaded"), tone: "text-gray-700" },
                { label: "Text extracted", value: countByStatus("text_extracted"), tone: "text-blue-700" },
              ].map((item) => (
                <div key={item.label} className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
                  <p className="text-sm text-gray-500">{item.label}</p>
                  <p className={`text-3xl font-bold mt-2 ${item.tone}`}>{loadingInvoices ? "—" : item.value}</p>
                </div>
              ))}
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="p-5 md:p-6 border-b border-gray-100">
                <h4 className="font-semibold text-lg">All invoices</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
                  <input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Search invoice or vendor..." className="sm:col-span-2 w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
                  <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm bg-white">
                    <option value="all">All statuses</option>
                    <option value="uploaded">Uploaded</option>
                    <option value="text_extracted">Text extracted</option>
                    <option value="analyzed">Analyzed</option>
                    <option value="needs_review">Needs review</option>
                    <option value="verified">Verified</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              </div>

              {loadingInvoices ? (
                <div className="p-10 text-center text-sm text-gray-500">Loading invoices...</div>
              ) : filteredInvoices.length === 0 ? (
                <div className="p-10 text-center text-sm text-gray-500">No invoices match your search.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-gray-50 text-gray-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Invoice number</th>
                        <th className="px-5 py-3 font-medium">Vendor</th>
                        <th className="px-5 py-3 font-medium">Invoice date</th>
                        <th className="px-5 py-3 font-medium text-right">Amount</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3 font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredInvoices.map((invoice) => (
                        <tr key={invoice.id} className="border-t border-gray-100 hover:bg-blue-50/40">
                          <td className="px-5 py-4 font-medium">{invoice.invoice_number || `Invoice #${invoice.id}`}<p className="text-xs text-gray-400 mt-1">ID: {invoice.id}</p></td>
                          <td className="px-5 py-4">{invoice.vendor_name || "—"}</td>
                          <td className="px-5 py-4">{invoice.invoice_date || "—"}</td>
                          <td className="px-5 py-4 text-right font-medium">{formatCurrency(invoice.total_amount, invoice.currency || "INR")}</td>
                          <td className="px-5 py-4"><span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${dashboardStatusClass(invoice.status)}`}>{String(invoice.status || "unknown").replaceAll("_", " ").toUpperCase()}</span></td>
                          <td className="px-5 py-4"><button onClick={() => handleOpenInvoice(invoice.id)} className="text-blue-700 font-semibold hover:underline">View details</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Vendor management */}
        {view === "vendors" && !invoiceDetails && (
          <section className="space-y-7">
            <div>
              <h3 className="text-2xl font-bold">Vendor management</h3>
              <p className="text-sm text-gray-500 mt-1">Register suppliers and manage their details.</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
              <form onSubmit={handleCreateVendor} className="lg:col-span-2 bg-white border border-gray-200 rounded-2xl shadow-sm p-6 space-y-4">
                <div className="flex items-center gap-2 mb-1">
                  <Building2 className="text-blue-600" size={21} />
                  <h4 className="font-semibold text-lg">Add new vendor</h4>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Vendor name <span className="text-red-500">*</span></label>
                  <input required maxLength={200} value={vendorForm.name} onChange={(e) => setVendorForm((v) => ({ ...v, name: e.target.value }))} placeholder="e.g. Aarav Office Supplies Pvt Ltd" className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">GSTIN</label>
                  <input maxLength={15} value={vendorForm.gstin} onChange={(e) => setVendorForm((v) => ({ ...v, gstin: e.target.value.toUpperCase() }))} placeholder="15-character GSTIN" className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm uppercase focus:ring-2 focus:ring-blue-500 outline-none" />
                  <p className="text-xs text-gray-400 mt-1">Leave blank for an unregistered vendor.</p>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Email</label>
                  <input type="email" maxLength={254} value={vendorForm.email} onChange={(e) => setVendorForm((v) => ({ ...v, email: e.target.value }))} placeholder="vendor@example.com" className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Address</label>
                  <textarea rows={3} maxLength={500} value={vendorForm.address} onChange={(e) => setVendorForm((v) => ({ ...v, address: e.target.value }))} placeholder="Vendor business address" className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none resize-y" />
                </div>
                {vendorMessage && (
                  <div className={`p-3 rounded-lg border text-sm ${vendorMessage.type === "success" ? "bg-green-50 text-green-800 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                    <div className="flex items-start gap-2">
                      {vendorMessage.type === "success" ? <CheckCircle2 size={18} className="shrink-0" /> : <AlertCircle size={18} className="shrink-0" />}
                      <span>{vendorMessage.text}</span>
                    </div>
                  </div>
                )}
                <button type="submit" disabled={savingVendor} className="w-full bg-[#19345B] hover:bg-blue-800 disabled:bg-gray-300 text-white font-semibold py-3 rounded-lg flex items-center justify-center gap-2">
                  {savingVendor ? <><Loader2 size={18} className="animate-spin" /> Saving...</> : "+ Create vendor"}
                </button>
              </form>

              <div className="lg:col-span-3 bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h4 className="font-semibold text-lg">Registered vendors</h4>
                    <p className="text-sm text-gray-500 mt-1">{vendors.length} vendor{vendors.length === 1 ? "" : "s"} in your database</p>
                  </div>
                  <button type="button" onClick={async () => { setLoadingVendors(true); try { setVendors(await getVendors()); } catch (err) { setVendorMessage({ type: "error", text: getApiErrorMessage(err, "Unable to refresh vendors.") }); } finally { setLoadingVendors(false); } }} className="border rounded-lg px-3 py-2 text-sm hover:bg-gray-50">Refresh list</button>
                </div>
                <div className="p-5 border-b border-gray-100">
                  <input value={vendorSearch} onChange={(e) => setVendorSearch(e.target.value)} placeholder="Search by vendor name or GSTIN..." className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
                </div>
                {loadingVendors ? (
                  <div className="p-10 text-center text-sm text-gray-500">Loading vendors...</div>
                ) : vendors.filter((v) => `${v.name || ""} ${v.gstin || ""}`.toLowerCase().includes(vendorSearch.toLowerCase())).length === 0 ? (
                  <div className="p-10 text-center text-sm text-gray-500">No vendors found. Add your first vendor using the form.</div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {vendors.filter((v) => `${v.name || ""} ${v.gstin || ""}`.toLowerCase().includes(vendorSearch.toLowerCase())).map((vendor) => (
                      <div key={vendor.id} className="p-5 flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0"><Building2 size={20} className="text-blue-600" /></div>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold break-words">{vendor.name}</p>
                          <p className="text-sm text-gray-500 mt-1">GSTIN: {vendor.gstin || "Not provided"}</p>
                          {vendor.email && <p className="text-sm text-gray-500">{vendor.email}</p>}
                          {vendor.address && <p className="text-sm text-gray-500 mt-1">{vendor.address}</p>}
                        </div>
                        <span className="text-xs bg-green-50 text-green-700 rounded-full px-2.5 py-1">ID: {vendor.id}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Upload form */}
        {view === "upload" && !invoiceDetails && (
          <section className="max-w-2xl mx-auto bg-white border border-gray-200 rounded-2xl shadow-sm p-6 md:p-9">

            <h3 className="text-lg font-semibold">
              Upload your invoice
            </h3>

            <p className="text-sm text-gray-500 mt-1 mb-6">
Select a registered vendor or choose an unregistered vendor. AI will extract supplier details from the PDF.
            </p>

            <div className="mb-5">
              <label className="block text-sm font-medium mb-2">
                Vendor
              </label>

              <select
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                disabled={loadingVendors || uploading}
                className="w-full border border-gray-300 rounded-lg px-4 py-3 text-sm bg-white focus:ring-2 focus:ring-blue-500 outline-none"
              >
                <option value="">
                  {loadingVendors ? "Loading vendors..." : "Select a vendor type"}
                </option>
                <option value="new">New / unregistered vendor (extract from PDF)</option>

                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name} ({vendor.gstin || "No GSTIN"})
                  </option>
                ))}
              </select>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium mb-2">
                Invoice number
              </label>

              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                disabled={uploading}
                placeholder="Example: INV-2026-001"
                className="w-full border border-gray-300 rounded-lg px-4 py-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
              />
            </div>

            {/* PDF upload */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!uploading) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => {
                if (!uploading) fileInputRef.current?.click();
              }}
              className={`border-2 border-dashed rounded-xl p-10 text-center transition ${
                uploading ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
              } ${
                isDragging
                  ? "border-blue-500 bg-blue-50"
                  : "border-gray-300 hover:border-blue-400 hover:bg-blue-50/40"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                disabled={uploading}
                className="hidden"
                onChange={(e) => {
                  handleFile(e.target.files[0]);
                  e.target.value = "";
                }}
              />

              <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mx-auto mb-5">
                <UploadCloud size={32} className="text-blue-600" />
              </div>

              <h4 className="font-semibold text-gray-800">
                Drag and drop your invoice here
              </h4>

              <p className="text-sm text-gray-500 mt-2">
                or click to browse PDF files
              </p>

              <span className="inline-block bg-gray-100 text-gray-600 text-xs px-3 py-1.5 rounded-md mt-5">
                PDF
              </span>

              <p className="text-xs text-gray-400 mt-4">
                Maximum file size: 10 MB
              </p>
            </div>

            {/* Selected file */}
            {selectedFile && (
              <div className="mt-5 flex items-center justify-between p-4 bg-blue-50 rounded-xl border border-blue-100">
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="text-blue-600 shrink-0" size={25} />

                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {selectedFile.name}
                    </p>

                    <p className="text-xs text-gray-500">
                      {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setSelectedFile(null)}
                  className="text-gray-500 hover:text-red-500 p-2"
                >
                  <X size={19} />
                </button>
              </div>
            )}

            {/* Processing */}
            {uploading && (
              <div className="mt-5 p-4 bg-blue-50 border border-blue-100 rounded-xl">
                <div className="flex items-center gap-3">
                  <Loader2 className="animate-spin text-blue-600" size={22} />

                  <div>
                    <p className="font-semibold text-blue-900 text-sm">
                      Processing your invoice
                    </p>

                    <p className="text-sm text-blue-700 mt-1">
                      {processingStep}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="mt-5 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                {error}
              </div>
            )}

            <button
              onClick={handleProcess}
              disabled={
                uploading ||
                loadingVendors ||
                !vendorId ||
                !invoiceNumber.trim() ||
                !selectedFile
              }
              className="w-full mt-6 bg-[#19345B] hover:bg-blue-800 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-semibold py-4 rounded-xl flex items-center justify-center gap-2 transition"
            >
              {uploading ? (
                <>
                  <Loader2 className="animate-spin" size={19} />
                  Processing...
                </>
              ) : (
                <>
                  Process Invoice
                  <ArrowRight size={19} />
                </>
              )}
            </button>

            <p className="text-center text-xs text-gray-400 mt-4">
              AI-generated data should be reviewed before payment approval.
            </p>
          </section>
        )}

        {/* Invoice review results */}
        {view === "detail" && invoiceDetails && (
          <section className="space-y-6">

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-green-700 mb-2">
                  <CheckCircle2 size={20} />
                  <span className="text-sm font-semibold">
                    Extraction and verification completed
                  </span>
                </div>

                <h3 className="text-2xl font-bold">Invoice Review</h3>

                <p className="text-sm text-gray-500 mt-1">
                  Invoice ID: {invoiceDetails.invoice_id}
                </p>
              </div>

              <button
                onClick={handleReset}
                disabled={reviewLoading}
                className="flex items-center justify-center gap-2 border border-gray-300 rounded-lg px-4 py-2.5 text-sm font-medium hover:bg-gray-50"
              >
                <RotateCcw size={16} />
                Back to dashboard
              </button>
            </div>

            {/* Verification summary */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                {
                  label: "Total checks",
                  value: verificationSummary?.total_checks ?? invoiceDetails.verification_results?.length ?? 0,
                  color: "text-gray-900",
                },
                {
                  label: "Passed",
                  value: verificationSummary?.passed ?? 0,
                  color: "text-green-600",
                },
                {
                  label: "Failed",
                  value: verificationSummary?.failed ?? 0,
                  color: "text-red-600",
                },
                {
                  label: "Needs review",
                  value: verificationSummary?.needs_review ?? 0,
                  color: "text-yellow-600",
                },
              ].map((item) => (
                <div key={item.label} className="bg-white border rounded-xl p-4">
                  <p className="text-xs text-gray-500">{item.label}</p>
                  <p className={`text-2xl font-bold mt-2 ${item.color}`}>
                    {item.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Current status */}
            <div className="bg-white border rounded-xl p-5">
              <p className="text-sm text-gray-500 mb-2">
                Current invoice status
              </p>

              <span
                className={`inline-flex px-3 py-1.5 rounded-full text-sm font-semibold ${
                  invoiceDetails.status === "approved"
                    ? "bg-green-100 text-green-700"
                    : invoiceDetails.status === "rejected"
                    ? "bg-red-100 text-red-700"
                    : invoiceDetails.status === "verified"
                    ? "bg-green-100 text-green-700"
                    : "bg-yellow-100 text-yellow-800"
                }`}
              >
                {invoiceDetails.status.replaceAll("_", " ").toUpperCase()}
              </span>
            </div>

            {/* Vendor */}
            <div className="bg-white border rounded-xl p-6">
              <div className="flex items-center gap-2 mb-5">
                <Building2 className="text-blue-600" size={20} />
                <h4 className="font-semibold">Vendor information</h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <p className="text-xs text-gray-500">Registered vendor</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.vendor?.registered_name || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">Extracted vendor name</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.vendor?.extracted_name || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">Registered GSTIN</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.vendor?.registered_gstin || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">Extracted GSTIN</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.vendor?.extracted_gstin || "—"}
                  </p>
                </div>
              </div>
            </div>

            {/* Invoice details */}
            <div className="bg-white border rounded-xl p-6">
              <div className="flex items-center gap-2 mb-5">
                <Receipt className="text-blue-600" size={20} />
                <h4 className="font-semibold">Invoice details</h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                <div>
                  <p className="text-xs text-gray-500">Uploaded invoice number</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.invoice_number || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">Extracted invoice number</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.extracted_invoice_number || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">Invoice date</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.invoice_date || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">Due date</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.due_date || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">Currency</p>
                  <p className="font-medium mt-1">
                    {invoiceDetails.currency || "INR"}
                  </p>
                </div>
              </div>
            </div>

            {/* Line items */}
            <div className="bg-white border rounded-xl p-6">
              <h4 className="font-semibold mb-5">Invoice line items</h4>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b text-gray-500">
                      <th className="py-3 pr-4">Description</th>
                      <th className="py-3 px-3">Qty</th>
                      <th className="py-3 px-3">Unit price</th>
                      <th className="py-3 pl-3 text-right">Total</th>
                    </tr>
                  </thead>

                  <tbody>
                    {(invoiceDetails.line_items || []).map((item) => (
                      <tr key={item.id} className="border-b last:border-0">
                        <td className="py-4 pr-4 font-medium">
                          {item.description}
                        </td>
                        <td className="py-4 px-3">
                          {item.quantity ?? "—"}
                        </td>
                        <td className="py-4 px-3">
                          {formatCurrency(item.unit_price)}
                        </td>
                        <td className="py-4 pl-3 text-right font-medium">
                          {formatCurrency(item.line_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Totals */}
            <div className="bg-white border rounded-xl p-6">
              <h4 className="font-semibold mb-5">Invoice totals</h4>

              <div className="space-y-3 max-w-md ml-auto text-sm">
                {[
                  ["Subtotal", invoiceDetails.subtotal],
                  ["CGST", invoiceDetails.cgst_amount],
                  ["SGST", invoiceDetails.sgst_amount],
                  ["IGST", invoiceDetails.igst_amount],
                  ["Total tax", invoiceDetails.tax_amount],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between">
                    <span className="text-gray-500">{label}</span>
                    <span>{formatCurrency(value)}</span>
                  </div>
                ))}

                <div className="border-t pt-4 flex justify-between text-lg font-bold">
                  <span>Grand total</span>
                  <span className="text-blue-700">
                    {formatCurrency(invoiceDetails.total_amount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Automated verification */}
            <div className="bg-white border rounded-xl p-6">
              <h4 className="font-semibold mb-5">
                Automated verification results
              </h4>

              <div className="space-y-3">
                {(invoiceDetails.verification_results || []).map((result, index) => (
                  <div
                    key={`${result.check_name}-${index}`}
                    className={`border rounded-lg p-4 ${statusColor(result.status)}`}
                  >
                    <div className="flex items-start gap-3">
                      {result.status === "passed" ? (
                        <CheckCircle2 size={19} className="shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle size={19} className="shrink-0 mt-0.5" />
                      )}

                      <div>
                        <p className="font-semibold text-sm capitalize">
                          {result.check_name.replaceAll("_", " ")}
                        </p>
                        <p className="text-sm mt-1">{result.message}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Audit history */}
            <div className="bg-white border rounded-xl p-6">
              <div className="flex items-center justify-between gap-3 mb-5">
                <div>
                  <h4 className="font-semibold">Audit history</h4>
                  <p className="text-sm text-gray-500 mt-1">
                    A record of human decisions made for this invoice.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fetchAuditLogs(invoiceDetails.invoice_id)}
                  disabled={loadingAuditLogs}
                  className="text-sm font-medium text-blue-700 hover:text-blue-900 disabled:text-gray-400"
                >
                  Refresh
                </button>
              </div>

              {loadingAuditLogs ? (
                <div className="flex items-center gap-2 text-sm text-gray-500 py-3">
                  <Loader2 className="animate-spin" size={17} />
                  Loading audit history...
                </div>
              ) : auditLogError ? (
                <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  {auditLogError}
                </p>
              ) : auditLogs.length === 0 ? (
                <p className="text-sm text-gray-500 bg-gray-50 rounded-lg p-4">
                  No audit decisions have been recorded for this invoice yet.
                </p>
              ) : (
                <div className="space-y-4">
                  {auditLogs.map((log) => {
                    const approved = log.action === "invoice_approved";
                    const rejected = log.action === "invoice_rejected";
                    const actionLabel = log.action
                      ? log.action.replaceAll("_", " ")
                      : "Audit event";

                    return (
                      <div key={log.id} className="border border-gray-200 rounded-lg p-4">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {approved ? (
                              <CheckCircle2 className="text-green-600" size={19} />
                            ) : rejected ? (
                              <Ban className="text-red-600" size={19} />
                            ) : (
                              <ClipboardCheck className="text-blue-600" size={19} />
                            )}
                            <span className="font-semibold text-sm capitalize">
                              {actionLabel}
                            </span>
                          </div>
                          <span className="text-xs text-gray-500">
                            {log.created_at
                              ? new Date(log.created_at).toLocaleString("en-IN")
                              : "Date unavailable"}
                          </span>
                        </div>
                        {log.details && (
                          <p className="text-sm text-gray-600 mt-3 whitespace-pre-wrap break-words">
                            {typeof log.details === "string"
                              ? log.details
                              : JSON.stringify(log.details, null, 2)}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Human review */}
            <div className="bg-white border border-blue-200 rounded-xl p-6">
              <div className="flex items-center gap-3 mb-2">
                <ClipboardCheck className="text-blue-600" size={23} />
                <h4 className="text-lg font-semibold">Human review decision</h4>
              </div>

              <p className="text-sm text-gray-500 mb-6">
                Review the extracted information and verification warnings.
                Record your decision below.
              </p>

              {canReview && (
                <>
                  {/* Reviewer */}
                  <div className="mb-5">
                    <label className="block text-sm font-medium mb-2">
                      Reviewer name
                    </label>

                    <input
                      type="text"
                      value={reviewer}
                      onChange={(e) => setReviewer(e.target.value)}
                      disabled={reviewLoading}
                      placeholder="Enter reviewer name"
                      maxLength={100}
                      className="w-full border border-gray-300 rounded-lg px-4 py-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>

                  {/* Approval comments */}
                  <div className="mb-5">
                    <label className="block text-sm font-medium mb-2">
                      Approval comments
                    </label>

                    <textarea
                      value={comments}
                      onChange={(e) => setComments(e.target.value)}
                      disabled={reviewLoading}
                      rows={3}
                      placeholder="Explain why this invoice is safe to approve..."
                      className="w-full border border-gray-300 rounded-lg px-4 py-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none resize-y"
                    />
                  </div>

                  {/* Rejection reason */}
                  <div className="mb-6">
                    <label className="block text-sm font-medium mb-2">
                      Rejection reason
                    </label>

                    <textarea
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      disabled={reviewLoading}
                      rows={3}
                      maxLength={1000}
                      placeholder="Explain why this invoice should be rejected..."
                      className="w-full border border-gray-300 rounded-lg px-4 py-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none resize-y"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      Minimum 5 characters required to reject.
                    </p>
                  </div>

                  {/* Decision buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button
                      onClick={handleApprove}
                      disabled={reviewLoading || !reviewer.trim()}
                      className="flex items-center justify-center gap-2 bg-green-700 hover:bg-green-800 disabled:bg-gray-300 text-white font-semibold py-3.5 rounded-lg transition"
                    >
                      {reviewLoading ? (
                        <Loader2 className="animate-spin" size={19} />
                      ) : (
                        <CheckCircle2 size={19} />
                      )}
                      Approve invoice
                    </button>

                    <button
                      onClick={handleReject}
                      disabled={
                        reviewLoading ||
                        !reviewer.trim() ||
                        rejectionReason.trim().length < 5
                      }
                      className="flex items-center justify-center gap-2 bg-red-700 hover:bg-red-800 disabled:bg-gray-300 text-white font-semibold py-3.5 rounded-lg transition"
                    >
                      {reviewLoading ? (
                        <Loader2 className="animate-spin" size={19} />
                      ) : (
                        <Ban size={19} />
                      )}
                      Reject invoice
                    </button>
                  </div>
                </>
              )}

              {/* Review message */}
              {reviewMessage && (
                <div
                  className={`mt-5 p-4 rounded-lg border text-sm ${
                    reviewMessage.type === "success"
                      ? "bg-green-50 text-green-800 border-green-200"
                      : "bg-red-50 text-red-700 border-red-200"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {reviewMessage.type === "success" ? (
                      <CheckCircle2 size={19} className="shrink-0" />
                    ) : (
                      <AlertCircle size={19} className="shrink-0" />
                    )}
                    {reviewMessage.text}
                  </div>
                </div>
              )}

              {/* Final status */}
              {isFinalStatus && (
                <div className={`mt-5 p-4 rounded-lg border ${
                  invoiceDetails.status === "approved"
                    ? "bg-green-50 border-green-200 text-green-800"
                    : "bg-red-50 border-red-200 text-red-800"
                }`}>
                  <p className="font-semibold">
                    {invoiceDetails.status === "approved"
                      ? "Invoice approved"
                      : "Invoice rejected"}
                  </p>
                  <p className="text-sm mt-1">
                    This invoice has received a human review decision.
                    The decision has been recorded in the audit log.
                  </p>
                </div>
              )}

              {!canReview && !isFinalStatus && (
                <p className="text-sm text-yellow-700 bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                  This invoice is not currently eligible for approval or rejection.
                </p>
              )}
            </div>

            {/* Human review notice */}
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-5">
              <div className="flex items-start gap-3">
                <ShieldCheck className="text-blue-700 shrink-0" size={22} />

                <div>
                  <h4 className="font-semibold text-blue-900">
                    Human decision is final
                  </h4>

                  <p className="text-sm text-blue-800 mt-1">
                    AI verification assists the accounts team but does not
                    authorize payments. Review all failed checks and supporting
                    documents before making a decision.
                  </p>
                </div>
              </div>
            </div>

          </section>
        )}

        {/* Features */}
        {view === "upload" && !invoiceDetails && (
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-6 mt-14 text-center">
            <div>
              <FileText className="mx-auto text-blue-600 mb-3" size={25} />
              <h4 className="font-semibold text-sm">Smart Extraction</h4>
              <p className="text-xs text-gray-500 mt-2">
                Extract invoice fields automatically.
              </p>
            </div>

            <div>
              <ShieldCheck className="mx-auto text-green-600 mb-3" size={25} />
              <h4 className="font-semibold text-sm">Automated Verification</h4>
              <p className="text-xs text-gray-500 mt-2">
                Identify mismatches and calculation errors.
              </p>
            </div>

            <div>
              <Sparkles className="mx-auto text-purple-600 mb-3" size={25} />
              <h4 className="font-semibold text-sm">Human Review</h4>
              <p className="text-xs text-gray-500 mt-2">
                Make informed approval decisions.
              </p>
            </div>
          </section>
        )}

      </main>

      {/* Footer */}
      <footer className="text-center py-7 border-t border-gray-200 text-xs text-gray-400">
        © 2026 SmartInvoice AI · Intelligent Invoice Processing
      </footer>

    </div>
  );
}

export default App;
