import * as React from "react";
import { FolderInput, FolderPlus, Loader2 } from "lucide-react";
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
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

export function CreateFolderModal({
  open,
  defaultParent,
  folders,
  isCreating,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  defaultParent: string;
  folders: string[];
  isCreating: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: { parentFolder: string; folderName: string }) => void;
}) {
  const { t } = useTranslation();
  const [parentFolder, setParentFolder] = React.useState(defaultParent || "documents/legal");
  const [folderName, setFolderName] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setParentFolder(defaultParent && defaultParent !== "all" ? defaultParent : "documents/legal");
      setFolderName("");
    }
  }, [defaultParent, open]);

  const parentChoices = React.useMemo(() => {
    const base = [
      "documents/legal",
      "documents/technical",
      "documents/compliance",
      "documents/billing",
      "network/assets",
      "tasks/attachments",
      "exports",
    ];
    return Array.from(new Set([...base, ...folders])).sort();
  }, [folders]);

  return (
    <Dialog open={open} onOpenChange={(o) => !isCreating && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <FolderPlus className="size-4 text-muted-foreground" />
            {t("workspace.fm_folder_create_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.fm_folder_create_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_folder_parent_label")}</Label>
            <Select value={parentFolder} onValueChange={setParentFolder}>
              <SelectTrigger className="h-8 w-full min-w-0 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {parentChoices.map((f) => (
                  <SelectItem key={f} value={f} className="text-xs font-mono">
                    {f}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_folder_name_label")}</Label>
            <Input
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder={t("workspace.fm_folder_name_placeholder")}
              className="h-8 text-xs font-mono"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isCreating} onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!folderName.trim() || isCreating}
            onClick={() => onSubmit({ parentFolder, folderName: folderName.trim() })}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isCreating && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.fm_folder_create_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MoveFileModal({
  keys,
  folders,
  isMoving,
  onClose,
  onConfirm,
}: {
  keys: string[];
  folders: string[];
  isMoving: boolean;
  onClose: () => void;
  onConfirm: (targetFolder: string) => void;
}) {
  const { t } = useTranslation();
  const [targetFolder, setTargetFolder] = React.useState("documents/technical");

  const choices = React.useMemo(() => {
    const base = [
      "documents/legal",
      "documents/technical",
      "documents/compliance",
      "documents/billing",
      "network/assets",
      "tasks/attachments",
      "exports",
    ];
    return Array.from(new Set([...base, ...folders])).sort();
  }, [folders]);

  return (
    <Dialog open={keys.length > 0} onOpenChange={(o) => !o && !isMoving && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <FolderInput className="size-4 text-muted-foreground" />
            {t("workspace.fm_move_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.fm_move_desc", { count: keys.length })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 py-1">
          <Label className="text-xs">{t("workspace.fm_move_target_label")}</Label>
          <Select value={targetFolder} onValueChange={setTargetFolder}>
            <SelectTrigger className="h-8 w-full min-w-0 text-xs font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {choices.map((f) => (
                <SelectItem key={f} value={f} className="text-xs font-mono">
                  {f}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isMoving} onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!targetFolder || isMoving}
            onClick={() => onConfirm(targetFolder)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isMoving && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.fm_move_btn_confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
