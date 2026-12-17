import type { CSSProperties, ReactNode } from "react";
import {
  BackendIcon,
  HugeiconsIcon,
  SearchIcon,
  SecurityIcon,
  SparklesIcon,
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

function GoogleSheetsBrandSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14.5 2H6.5A2 2 0 0 0 4.5 4v16a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7L14.5 2Z" fill="#0F9D58" />
      <path d="M14.5 2v5h5L14.5 2Z" fill="#87CEAC" />
      <path d="M7.5 11.5h9v7h-9v-7Zm1.3 1.3v1.6h2.6v-1.6H8.8Zm3.9 0v1.6h2.5v-1.6h-2.5Zm-3.9 2.9v1.5h2.6v-1.5H8.8Zm3.9 0v1.5h2.5v-1.5h-2.5Z" fill="#FFFFFF" />
    </svg>
  );
}

function GoogleAppsScriptBrandSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="4.5" fill="#4285F4" />
      <path
        d="M11.6 7.5 16.5 12l-4.9 4.5v-2.8H7.2v-3.4h4.4V7.5Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function GoogleDriveBrandSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8.7 3.5h6.6l5.8 10h-6.6L8.7 3.5Z" fill="#FFBA00" />
      <path d="M2.9 13.5 8.7 3.5l3.3 5.7-5.8 10L2.9 13.5Z" fill="#00AC47" />
      <path d="M6.2 19.2h11.6l3.3-5.7H9.5l-3.3 5.7Z" fill="#2684FC" />
      <path d="M17.8 19.2 21.1 13.5h-6.6l3.3 5.7Z" fill="#0066DA" />
      <path d="M8.7 3.5 12 9.2 15.3 3.5H8.7Z" fill="#EA4335" />
    </svg>
  );
}

function GmailBrandSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 7.5v10a1.5 1.5 0 0 0 1.5 1.5H6V11l6 4.5L18 11v8h1.5A1.5 1.5 0 0 0 21 17.5v-10a1.5 1.5 0 0 0-2.4-1.2L12 11.2 5.4 6.3A1.5 1.5 0 0 0 3 7.5Z" fill="#EA4335" />
      <path d="M3 9v8.5A1.5 1.5 0 0 0 4.5 19H6v-7.8L3 9Z" fill="#4285F4" />
      <path d="M21 9v8.5a1.5 1.5 0 0 1-1.5 1.5H18v-7.8L21 9Z" fill="#34A853" />
      <path d="m18 11.2 3-2.2V7.5a1.5 1.5 0 0 0-2.4-1.2L18 6.8v4.4Z" fill="#FBBC04" />
    </svg>
  );
}

export function getToolCategoryIcon(
  categoryRaw: string,
  sizeStyle: CSSProperties = { width: 16, height: 16 },
  iconUrl?: string,
): ReactNode {
  const w = Number(sizeStyle.width || 16);
  const h = Number(sizeStyle.height || 16);
  const size = Math.max(14, Math.min(22, Math.round((w + h) / 2)));

  if (iconUrl && /^https?:\/\//i.test(iconUrl)) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white shadow-xs">
        <img src={iconUrl} alt="" style={{ width: size, height: size, objectFit: "contain" }} />
      </div>
    );
  }

  const cat = String(categoryRaw || "").toLowerCase();

  if (cat.includes("sheet") || cat.includes("excel") || cat.includes("workbook") || cat.includes("registry")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white shadow-xs">
        <GoogleSheetsBrandSvg size={size} />
      </div>
    );
  }

  if (cat.includes("script") || cat.includes("bridge") || cat.includes("workspace")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white shadow-xs">
        <GoogleAppsScriptBrandSvg size={size} />
      </div>
    );
  }

  if (cat.includes("drive") || cat.includes("receipt") || cat.includes("file") || cat.includes("storage")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white shadow-xs">
        <GoogleDriveBrandSvg size={size} />
      </div>
    );
  }

  if (cat.includes("gmail") || cat.includes("mail") || cat.includes("email") || cat.includes("notif")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white shadow-xs">
        <GmailBrandSvg size={size} />
      </div>
    );
  }

  if (cat.includes("ocr") || cat.includes("vision") || cat.includes("ai") || cat.includes("model")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#d6e4ff] bg-[#f0f5ff] text-[#0052CC] shadow-xs">
        <HugeiconsIcon icon={SparklesIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("auth") || cat.includes("security") || cat.includes("rbac") || cat.includes("perm")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#1A1F2E] shadow-xs">
        <HugeiconsIcon icon={SecurityIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("trace") || cat.includes("search") || cat.includes("lookup")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#64748b] shadow-xs">
        <HugeiconsIcon icon={SearchIcon} size={size} />
      </div>
    );
  }

  if (cat.includes("backend") || cat.includes("server") || cat.includes("api")) {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#64748b] shadow-xs">
        <HugeiconsIcon icon={BackendIcon} size={size} />
      </div>
    );
  }

  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#64748b] shadow-xs">
      <HugeiconsIcon icon={ToolsIcon} size={size} />
    </div>
  );
}
