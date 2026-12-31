import { useTranslation } from "@k2net/i18n";

export type GateStepNumber = 1 | 2 | 3 | 4;

const STEPS: readonly { num: GateStepNumber; labelKey: string }[] = [
  { num: 1, labelKey: "fieldOps.native_gate_step_1" },
  { num: 2, labelKey: "fieldOps.native_gate_step_2" },
  { num: 3, labelKey: "fieldOps.native_gate_step_3" },
  { num: 4, labelKey: "fieldOps.native_gate_step_4" },
];

export function GateStepIndicator({ activeStep }: { activeStep: GateStepNumber }) {
  const { t } = useTranslation();
  return (
    <div className="w-full max-w-md mx-auto pt-[calc(env(safe-area-inset-top)+1rem)] px-4 pb-2">
      <div className="grid grid-cols-4 gap-1.5">
        {STEPS.map((step) => {
          const isCurrent = step.num === activeStep;
          const isCompleted = step.num < activeStep;
          return (
            <div key={step.num} className="space-y-1">
              <div
                className={`h-1 rounded-full transition-colors ${
                  isCompleted || isCurrent ? "bg-foreground" : "bg-border"
                }`}
              />
              <p
                className={`text-[10px] font-medium truncate ${
                  isCurrent ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {step.num}. {t(step.labelKey)}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
