"use client";

import * as React from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "../utils";
import { Button } from "./button";
import { Calendar } from "./calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./dropdown-menu";

function parseIsoDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10) - 1;
  const day = Number.parseInt(match[3], 10);
  const d = new Date(year, month, day);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface DatePickerProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clearLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function DatePicker({
  value,
  onChange,
  placeholder = "YYYY-MM-DD",
  clearLabel,
  disabled = false,
  className,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selectedDate = React.useMemo(() => parseIsoDate(value), [value]);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn(
            "h-8 w-full justify-between rounded-md border-input bg-transparent px-2.5 text-xs font-mono font-normal hover:bg-muted/40",
            !value && "text-muted-foreground",
            className
          )}
        >
          <span className="truncate">{value || placeholder}</span>
          <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={4}
        className="z-[60] w-auto rounded-md border border-border bg-popover p-0 text-popover-foreground shadow-md"
      >
        <Calendar
          mode="single"
          selected={selectedDate}
          defaultMonth={selectedDate}
          onSelect={(date) => {
            if (!date) return;
            onChange(formatIsoDate(date));
            setOpen(false);
          }}
        />
        {value && clearLabel && (
          <div className="flex justify-end border-t border-border/60 px-2.5 py-1.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="h-6 gap-1 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
              {clearLabel}
            </Button>
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface MonthPickerProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  locale?: string;
  disabled?: boolean;
  className?: string;
}

export function MonthPicker({
  value,
  onChange,
  placeholder = "YYYY-MM",
  locale = "en",
  disabled = false,
  className,
}: MonthPickerProps) {
  const [open, setOpen] = React.useState(false);

  const parsed = React.useMemo(() => {
    const match = /^(\d{4})-(\d{2})$/.exec((value || "").trim());
    if (!match) return null;
    return {
      year: Number.parseInt(match[1], 10),
      monthIndex: Number.parseInt(match[2], 10) - 1,
    };
  }, [value]);

  const [viewYear, setViewYear] = React.useState<number>(
    () => parsed?.year ?? new Date().getFullYear()
  );

  React.useEffect(() => {
    if (open && parsed) {
      setViewYear(parsed.year);
    }
  }, [open, parsed]);

  const monthLabels = React.useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { month: "short" });
    return Array.from({ length: 12 }, (_, idx) => fmt.format(new Date(2026, idx, 1)));
  }, [locale]);

  const displayLabel = React.useMemo(() => {
    if (!parsed) return "";
    const label = monthLabels[parsed.monthIndex] || String(parsed.monthIndex + 1).padStart(2, "0");
    return `${value} (${label} ${parsed.year})`;
  }, [monthLabels, parsed, value]);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn(
            "h-8 w-full justify-between rounded-md border-input bg-transparent px-2.5 text-xs font-mono font-normal hover:bg-muted/40",
            !value && "text-muted-foreground",
            className
          )}
        >
          <span className="truncate">{displayLabel || placeholder}</span>
          <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={4}
        className="z-[60] w-[240px] rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-md"
      >
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setViewYear((y) => y - 1)}
            className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
            aria-label="Previous year"
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="font-mono text-xs font-medium text-foreground">{viewYear}</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setViewYear((y) => y + 1)}
            className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
            aria-label="Next year"
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {monthLabels.map((label, idx) => {
            const isSelected = parsed?.year === viewYear && parsed?.monthIndex === idx;
            const monthVal = `${viewYear}-${String(idx + 1).padStart(2, "0")}`;
            return (
              <Button
                key={monthVal}
                type="button"
                size="xs"
                variant={isSelected ? "default" : "ghost"}
                onClick={() => {
                  onChange(monthVal);
                  setOpen(false);
                }}
                className={cn(
                  "h-7 w-full rounded-md text-xs font-medium",
                  !isSelected && "text-foreground hover:bg-muted"
                )}
              >
                {label}
              </Button>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
