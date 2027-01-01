import { ProfileBar } from '../components/common/InstanceProfile.jsx'
/**
 * Dataset Maker page — build a face dataset for LoRA character training:
 * generate Klein variations from a reference, import real photos, curate,
 * caption (Qwen3-VL), and export a training-ready ZIP.
 */
import { useDataset } from '../hooks/useDataset';
import DatasetListPanel from '../components/dataset/DatasetListPanel';
import DatasetWorkspace from '../components/dataset/DatasetWorkspace';
import PluginSlot from '../plugins/PluginSlot.jsx';

export default function DatasetPage() {
  const ds = useDataset();
  return (
    <div className="mx-auto w-full min-w-0">
      {ds.currentId ? (
        <DatasetWorkspace ds={ds} onBack={() => ds.setCurrentId(null)} />
      ) : (
        /* Full page width: the library is a desktop-first
           browsing surface — more columns beat a narrower reading measure.
           The empty-state hero and the creation form re-cap themselves. */
        <div className="flex min-w-0 flex-col gap-3">
          <ProfileBar />
          {/* onRename is the fork's and upstream's call site does not pass it —
              taking their side verbatim would silently remove dataset renaming
              while leaving renameDataset live in useDataset. */}
          <DatasetListPanel datasets={ds.datasets} listStatus={ds.listStatus} onRetryList={ds.retryList} onOpen={ds.open} onCreate={ds.create}
            onDelete={ds.deleteDataset} onRename={ds.renameDataset} onRestore={ds.importBackup}
            onUpdateTrained={ds.updateTrained}
            onExportZip={ds.exportZipFor} onExportBackup={ds.exportBackupFor}
            backup={{
              start: ds.backupEverything, job: ds.backupJob,
              download: ds.downloadBackup, openFolder: ds.openBackupsFolder,
              dismiss: ds.dismissBackup,
              restoreJob: ds.restoreJob, dismissRestore: ds.dismissRestore,
            }} />
          {/* Video training sets live in the SAME library, below the image ones —
              they are datasets, and a second LIBRARY for them would be a second
              place to remember. That rule was always about the list, and it
              still holds: opening one now goes to its own workspace at
              /video-dataset/<id>, exactly as opening an image dataset swaps this
              page for DatasetWorkspace. One library, two kinds of set, a
              workspace each. */}
          {/* The other kinds of training set a plugin brings (the video lane's
              list of video datasets): the `datasets.section` slot. */}
          <PluginSlot slot="datasets.section" surface="datasets" />
        </div>
      )}
    </div>
  );
}
