import type { CSSProperties, ReactNode } from "react";
import {
  BackendIcon,
  DriveIcon,
  HugeiconsIcon,
  MailIcon,
  ScriptIcon,
  SearchIcon,
  SecurityIcon,
  SparklesIcon,
  SpreadsheetIcon,
  ToolsIcon,
} from "./icons";

const FRIENDLY_TOOL_NAMES: Record<string, string> = {
  read_registry: "Checked reimbursement records",
  check_sheet: "Checked Google Sheets",
  check_drive: "Verified Google Drive receipt",
  check_apps_script: "Checked Apps Script connection",
  check_backend: "Checked SnapNPay server",
  check_gmail: "Checked email notifications",
  ocr_check: "Verified bill amount with AI Vision",
};

export function formatToolName(rawName: string): string {
  const key = String(rawName || "").trim().toLowerCase().replace(/\s+/g, "_");
  if (FRIENDLY_TOOL_NAMES[key]) return FRIENDLY_TOOL_NAMES[key];
  return String(rawName || "Operational check")
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getToolCategoryIcon(
  categoryRaw: string,
  sizeStyle: CSSProperties = { width: 18, height: 18 },
  iconUrl?: string,
): ReactNode {
  const w = Number(sizeStyle.width || 18);
  const h = Number(sizeStyle.height || 18);
  const size = Math.max(14, Math.min(24, Math.round((w + h) / 2)));

  if (iconUrl && /^https?:\/\//i.test(iconUrl)) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white shadow-xs">
        <img src={iconUrl} alt="" style={{ width: size, height: size, objectFit: "contain" }} />
      </div>
    );
  }

  const cat = String(categoryRaw || "").toLowerCase();

  if (cat.includes("sheet") || cat.includes("excel") || cat.includes("workbook") || cat.includes("registry")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
        <HugeiconsIcon icon={SpreadsheetIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("drive") || cat.includes("receipt") || cat.includes("file") || cat.includes("storage")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700">
        <HugeiconsIcon icon={DriveIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("gmail") || cat.includes("mail") || cat.includes("email") || cat.includes("notif")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
        <HugeiconsIcon icon={MailIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("script") || cat.includes("bridge") || cat.includes("workspace")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700">
        <HugeiconsIcon icon={ScriptIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("ocr") || cat.includes("vision") || cat.includes("ai") || cat.includes("model")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 text-violet-700">
        <HugeiconsIcon icon={SparklesIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("auth") || cat.includes("security") || cat.includes("rbac") || cat.includes("perm")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700">
        <HugeiconsIcon icon={SecurityIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("trace") || cat.includes("search") || cat.includes("lookup")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
        <HugeiconsIcon icon={SearchIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("backend") || cat.includes("server") || cat.includes("api")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-[#142847]">
        <HugeiconsIcon icon={BackendIcon} size={size} />
      </div>
    );
  }

  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700">
      <HugeiconsIcon icon={ToolsIcon} size={size} />
    </div>
  );
}
