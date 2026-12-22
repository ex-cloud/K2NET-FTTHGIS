import type { VaultFileItemResponse } from "./file-manager-types";
import type { useTenantFileManager } from "./useTenantFileManager";
import {
  FileDeleteConfirmDialog,
  FileEditMetadataModal,
  FilePreviewModal,
  FileUploadModal,
} from "./FileManagerModals";
import {
  CreateFolderModal,
  DeleteFolderConfirmDialog,
  MoveFileModal,
  RenameFolderModal,
} from "./FileManagerActionModals";

type FileManagerHook = ReturnType<typeof useTenantFileManager>;

export function FileManagerDialogs({
  projects,
  folders,
  targetUploadFolder,
  defaultParentFolder,
  uploadOpen,
  droppedFile,
  newFolderOpen,
  renameFolderTarget,
  deleteFolderTarget,
  moveKeys,
  editTarget,
  previewTarget,
  deleteSingleTarget,
  deleteBulkTargets,
  uploadMutation,
  createFolderMutation,
  renameFolderMutation,
  deleteFolderMutation,
  moveObjectsMutation,
  updateMetadataMutation,
  deleteSingleMutation,
  bulkDeleteMutation,
  downloadFile,
  onUploadOpenChange,
  onUploadSuccess,
  onNewFolderOpenChange,
  onFolderCreated,
  onRenameFolderClose,
  onFolderRenamed,
  onDeleteFolderClose,
  onFolderDeleted,
  onMoveClose,
  onMoveSuccess,
  onEditClose,
  onPreviewClose,
  onDeleteClose,
  onDeleteSingleSuccess,
  onDeleteBulkSuccess,
}: {
  projects: FileManagerHook["projects"];
  folders: string[];
  targetUploadFolder: string;
  defaultParentFolder: string;
  uploadOpen: boolean;
  droppedFile: File | null;
  newFolderOpen: boolean;
  renameFolderTarget: string | null;
  deleteFolderTarget: string | null;
  moveKeys: string[];
  editTarget: VaultFileItemResponse | null;
  previewTarget: VaultFileItemResponse | null;
  deleteSingleTarget: VaultFileItemResponse | null;
  deleteBulkTargets: VaultFileItemResponse[];
  uploadMutation: FileManagerHook["uploadMutation"];
  createFolderMutation: FileManagerHook["createFolderMutation"];
  renameFolderMutation: FileManagerHook["renameFolderMutation"];
  deleteFolderMutation: FileManagerHook["deleteFolderMutation"];
  moveObjectsMutation: FileManagerHook["moveObjectsMutation"];
  updateMetadataMutation: FileManagerHook["updateMetadataMutation"];
  deleteSingleMutation: FileManagerHook["deleteSingleMutation"];
  bulkDeleteMutation: FileManagerHook["bulkDeleteMutation"];
  downloadFile: FileManagerHook["downloadFile"];
  onUploadOpenChange: (open: boolean) => void;
  onUploadSuccess: (key?: string) => void;
  onNewFolderOpenChange: (open: boolean) => void;
  onFolderCreated: (folder?: string) => void;
  onRenameFolderClose: () => void;
  onFolderRenamed: (oldFolder: string, newFolder?: string) => void;
  onDeleteFolderClose: () => void;
  onFolderDeleted: (folder: string) => void;
  onMoveClose: () => void;
  onMoveSuccess: () => void;
  onEditClose: () => void;
  onPreviewClose: () => void;
  onDeleteClose: () => void;
  onDeleteSingleSuccess: (key: string) => void;
  onDeleteBulkSuccess: (keys: string[]) => void;
}) {
  return (
    <>
      <FileUploadModal
        open={uploadOpen}
        onOpenChange={onUploadOpenChange}
        projects={projects}
        availableFolders={folders}
        defaultFolder={targetUploadFolder}
        initialFile={droppedFile}
        isUploading={uploadMutation.isPending}
        onSubmit={(payload) =>
          uploadMutation.mutate(payload, {
            onSuccess: (created) => onUploadSuccess(created?.key),
          })
        }
      />

      <CreateFolderModal
        open={newFolderOpen}
        defaultParent={defaultParentFolder}
        folders={folders}
        isCreating={createFolderMutation.isPending}
        onOpenChange={onNewFolderOpenChange}
        onSubmit={(payload) =>
          createFolderMutation.mutate(payload, {
            onSuccess: (res) => onFolderCreated(res?.folder),
          })
        }
      />

      <RenameFolderModal
        folder={renameFolderTarget}
        isRenaming={renameFolderMutation.isPending}
        onClose={onRenameFolderClose}
        onConfirm={(payload) =>
          renameFolderMutation.mutate(payload, {
            onSuccess: (res) => onFolderRenamed(payload.folder, res?.newFolder),
          })
        }
      />

      <DeleteFolderConfirmDialog
        folder={deleteFolderTarget}
        isDeleting={deleteFolderMutation.isPending}
        onClose={onDeleteFolderClose}
        onConfirm={(folder) =>
          deleteFolderMutation.mutate(folder, {
            onSuccess: () => onFolderDeleted(folder),
          })
        }
      />

      <MoveFileModal
        keys={moveKeys}
        folders={folders}
        isMoving={moveObjectsMutation.isPending}
        onClose={onMoveClose}
        onConfirm={(targetFolder) =>
          moveObjectsMutation.mutate(
            { keys: moveKeys, targetFolder },
            { onSuccess: onMoveSuccess }
          )
        }
      />

      <FileEditMetadataModal
        file={editTarget}
        projects={projects}
        isSaving={updateMetadataMutation.isPending}
        onClose={onEditClose}
        onSave={(payload) =>
          updateMetadataMutation.mutate(payload, { onSuccess: onEditClose })
        }
      />

      <FilePreviewModal
        file={previewTarget}
        onClose={onPreviewClose}
        onDownload={(item) => void downloadFile(item)}
      />

      <FileDeleteConfirmDialog
        singleTarget={deleteSingleTarget}
        bulkTargets={deleteBulkTargets}
        isDeleting={deleteSingleMutation.isPending || bulkDeleteMutation.isPending}
        onClose={onDeleteClose}
        onConfirmSingle={(key, force) =>
          deleteSingleMutation.mutate(
            { key, force },
            { onSuccess: () => onDeleteSingleSuccess(key) }
          )
        }
        onConfirmBulk={(keys, force) =>
          bulkDeleteMutation.mutate(
            { keys, force },
            { onSuccess: () => onDeleteBulkSuccess(keys) }
          )
        }
      />
    </>
  );
}
