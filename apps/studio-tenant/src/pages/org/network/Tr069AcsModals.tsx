import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Button,
  Input,
  Label,
} from "@k2net/ui";
import { AlertTriangle, Loader2, Wifi } from "lucide-react";
import { useTranslation } from "@k2net/i18n";

export function Tr069WifiModal({
  open,
  serialNumber,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  open: boolean;
  serialNumber: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (ssid: string, password: string) => void;
}) {
  const { t } = useTranslation();
  const [ssid, setSsid] = React.useState("");
  const [password, setPassword] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setSsid("");
      setPassword("");
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ssid.trim() || password.trim().length < 8) return;
    onConfirm(ssid.trim(), password.trim());
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <Wifi className="size-4 text-muted-foreground" />
              {t("inventory.acs_wifi_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("inventory.acs_wifi_desc", { sn: serialNumber })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.acs_field_ssid")}</Label>
            <Input value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="K2NET-Fiber-5G" className="h-8 text-xs" required />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.acs_field_wifi_pass")}</Label>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} className="h-8 text-xs font-mono" required />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !ssid.trim() || password.trim().length < 8} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.acs_btn_wifi")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Tr069RebootConfirmDialog({
  open,
  serialNumber,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  open: boolean;
  serialNumber: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("inventory.acs_reboot_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.acs_reboot_desc", { sn: serialNumber })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" variant="destructive" disabled={isSubmitting} onClick={onConfirm} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("inventory.acs_btn_reboot")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
