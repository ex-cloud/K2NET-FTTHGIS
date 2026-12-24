import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";

export interface CreateTicketPayload {
  type: "TICKET" | "PROJECT";
  title: string;
  description?: string;
  priority: "URGENT" | "HIGH" | "NORMAL" | "LOW";
  referenceType: string;
  referenceId?: string;
  scope: "TENANT_INTERNAL";
  projectId?: string;
  ticketSource?: string;
}

interface CreateTicketModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  isSubmitting: boolean;
  onSubmit: (payload: CreateTicketPayload) => void;
}

export function CreateTicketModal({
  open,
  onOpenChange,
  projectId,
  isSubmitting,
  onSubmit,
}: CreateTicketModalProps) {
  const { t } = useTranslation();
  const [title, setTitle] = React.useState("");
  const [type, setType] = React.useState<"TICKET" | "PROJECT">("TICKET");
  const [priority, setPriority] = React.useState<"URGENT" | "HIGH" | "NORMAL" | "LOW">("NORMAL");
  const [description, setDescription] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setTitle("");
      setType("TICKET");
      setPriority("NORMAL");
      setDescription("");
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error(t("issues.title_required"));
      return;
    }
    onSubmit({
      type,
      title: title.trim(),
      description: description.trim() || undefined,
      priority,
      referenceType: "PROJECT",
      referenceId: projectId || undefined,
      scope: "TENANT_INTERNAL",
      projectId: projectId || undefined,
      ticketSource: "MANUAL",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-muted text-foreground border border-border">
              <AlertTriangle className="size-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                {t("issues.create_modal_title")}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t("issues.create_modal_desc")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">{t("issues.field_title")}</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("issues.field_title_placeholder")}
              className="h-8 text-xs"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("issues.field_type")}</Label>
              <Select value={type} onValueChange={(v) => setType(v as "TICKET" | "PROJECT")}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TICKET">{t("issues.type_ticket")}</SelectItem>
                  <SelectItem value="PROJECT">{t("issues.type_project")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("issues.field_priority")}</Label>
              <Select
                value={priority}
                onValueChange={(v) =>
                  setPriority(v as "URGENT" | "HIGH" | "NORMAL" | "LOW")
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="URGENT">{t("issues.priority_urgent")}</SelectItem>
                  <SelectItem value="HIGH">{t("issues.priority_high")}</SelectItem>
                  <SelectItem value="NORMAL">{t("issues.priority_normal")}</SelectItem>
                  <SelectItem value="LOW">{t("issues.priority_low")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">{t("issues.field_description")}</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("issues.field_description_placeholder")}
              className="text-xs min-h-[72px] resize-none"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  {t("inventory.saving")}
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3.5" />
                  {t("issues.create_ticket")}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
