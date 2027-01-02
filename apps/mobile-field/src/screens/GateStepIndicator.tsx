import { useTranslation } from "@k2net/i18n";

export type GateStepNumber = 1 | 2 | 3 | 4;

const STEPS: readonly { num: GateStepNumber; labelKey: string }[] = [
  { num: 1, labelKey: "fieldOps.native_gate_step_1" },
  { num: 2, labelKey: "fieldOps.native_gate_step_2" },
  { num: 3, labelKey: "fieldOps.native_gate_step_3" },
  { num: 4, labelKey: "fieldOps.native_gate_step_4" },
];

export function GateStepIndicator({ activeStep }: { activeStep: GateStepNumber }) {
  const { t, locale, setLocale } = useTranslation();
  const activeStepMeta = STEPS.find((s) => s.num === activeStep) ?? STEPS[0];

  return (
    <header className="w-full max-w-md mx-auto pt-[max(env(safe-area-inset-top),1.5rem)] px-5 pb-3">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center size-5 rounded-full bg-foreground text-background text-[11px] font-semibold shrink-0">
            {activeStep}
          </span>
          <div className="min-w-0 flex items-center gap-1.5 text-xs">
            <span className="font-medium text-foreground truncate">
              {t(activeStepMeta.labelKey)}
            </span>
            <span className="text-muted-foreground shrink-0">·</span>
            <span className="text-[11px] text-muted-foreground shrink-0">
              {t("fieldOps.native_gate_step_counter", { step: activeStep })}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setLocale(locale === "id" ? "en" : "id")}
          className="h-6 px-2 rounded-md border border-border bg-card text-[10px] font-mono font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0 cursor-pointer"
          aria-label="Toggle language"
        >
          {locale === "id" ? "ID" : "EN"}
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {STEPS.map((step) => {
          const isFilled = step.num <= activeStep;
          return (
            <div
              key={step.num}
              className={`h-1.5 rounded-full transition-colors ${
                isFilled ? "bg-foreground" : "bg-border"
              }`}
            />
          );
        })}
      </div>
    </header>
  );
}
