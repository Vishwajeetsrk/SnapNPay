import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  FileSpreadsheet,
  HardDrive,
  Mail,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

export type HugeIconType = LucideIcon;

export const ArrowDown01Icon = ChevronDown;
export const ToolsIcon = Wrench;
export const SpreadsheetIcon = FileSpreadsheet;
export const DriveIcon = HardDrive;
export const MailIcon = Mail;
export const ScriptIcon = Cpu;
export const BackendIcon = Server;
export const SecurityIcon = ShieldCheck;
export const SparklesIcon = Sparkles;
export const SearchIcon = Search;
export const CheckStatusIcon = CheckCircle2;
export const WarningStatusIcon = AlertTriangle;
export const WaitingStatusIcon = Clock;
export const FailedStatusIcon = XCircle;

export function HugeiconsIcon({
  icon: Icon,
  size = 18,
  className,
  ...rest
}: {
  icon: LucideIcon;
  size?: number;
  className?: string;
} & Omit<LucideProps, "size">) {
  return <Icon size={size} className={className} aria-hidden="true" {...rest} />;
}
