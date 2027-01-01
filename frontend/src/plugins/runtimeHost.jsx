import { libraryUrl, openLibraryItem, profileKey, profiles, rowKey } from '../api/profiles.js'
import { ProfileBar, ProfileChip } from '../components/common/InstanceProfile.jsx'
import H3LoraPicker from '../components/shared/H3LoraPicker.jsx'
import { canvasServices } from './canvasRuntime.js'
import PromptOverrideField from '../components/common/PromptOverrideField.jsx'
import { improveEngine, availableImproveEngines, improvementAvailable } from './hostCatalog.js'
// JSX services are wired by the application entry, keeping loadPlugins.js
// importable in Node. Every context here is the same one the app provides.
import { useToast } from '../components/common/Toast.jsx'
import { controlHeight } from '../components/common/controls.js'
import Pagination from '../components/common/Pagination.jsx'
import { paginate } from '../utils/datasetLibrary.js'
import { HelpBadge } from '../help/HelpMode.jsx'
import FolderCategoryFields from '../components/dataset/FolderCategoryFields.jsx'
import { requestHelpTip } from '../help/helpTips.js'
import GlobalModelPicker from '../components/shared/GlobalModelPicker.jsx'
import { installActionLabel } from './hostCatalog.js'
import { configureRuntimeServices } from './loadPlugins.js'
import { Card, SecretField, TextField, StatusBadge } from '../components/settings/primitives.jsx'
import ResetToDefault from '../components/settings/ResetToDefault.jsx'
import EngineCard from '../components/dataset/EngineCard.jsx'
import SettingsLink from '../components/common/SettingsLink.jsx'
import PexelsAttribution from '../components/dataset/PexelsAttribution.jsx'
import InstallRunner from '../components/setup/InstallRunner.jsx'
import KleinModelSetting from '../components/shared/KleinModelSetting.jsx'
import { useFocusTrap } from '../hooks/useFocusTrap.js'
import { useCapabilities } from '../context/CapabilitiesContext.jsx'
import { localEngineUnavailableReason } from '../utils/localEngineReason.js'
import { postJson as postJsonResult } from '../hooks/useDataset.js'
import PluginSlot, { hasContributions } from './PluginSlot.jsx'
import { LocationEditor } from '../components/shared/LocationEditor.jsx'
import TrainingProgress from '../components/dataset/TrainingProgress.jsx'
import { BaseModelChip, DatasetVersionChip, RunIdChip } from '../components/dataset/RunIdentityBadges.jsx'
import { UseDatasetCaptionsButton } from '../components/dataset/UseDatasetCaptionsButton.jsx'
import { RunsHub, RunsHubContent, FullArtifactStatus, StatusBadge as RunStatusBadge,
  timeAgo, famLabel, AutoRetryBadges, RecipeWarning, checkpointHref } from '../components/runs/RunsHub.jsx'
import { postWithConfirmations, RETRY_CONFIRMABLE_REFUSALS } from '../utils/trainingRefusals.js'
// DIVERGENCE 4 -- upstream imports its Vast.ai referral helpers here and hands
// them to every plugin through the SDK surface below. This fork carries no
// referral lane (utils/vastReferral.js, VastLink.jsx and
// VastReferralDisclosure.jsx are all deleted), so the surface keeps its SHAPE
// and carries nothing: a plugin that reads it gets a plain URL builder with no
// referral id, and the disclosure renders nothing. Removing the keys instead
// would make a plugin that destructures them crash at load.
const VAST_REFERRAL_ID = ''
const vastUrl = (path = '') => `https://cloud.vast.ai/${String(path).replace(/^\/+/, '')}`
const vastSignupUrl = () => 'https://cloud.vast.ai/'
const VastLink = ({ children, ...rest }) => <a href={vastUrl()} {...rest}>{children}</a>
const VastReferralDisclosure = () => null
import FolderPickerField from '../components/common/FolderPicker.jsx'
import { GuideInfoDot } from '../components/common/GuideSectionModal.jsx'
import GeneratedImageLightbox from '../components/shared/GeneratedImageLightbox.jsx'
import SliderLock, { useSliderLock } from '../components/shared/SliderLock.jsx'
import StudioActionBar from '../components/dataset/studio/StudioActionBar.jsx'
import { Stat, Chip, FilterGroup, GroupLabel, PassButton } from '../components/bank/BankAtoms.jsx'
import BankLaneTabs, { laneTabClass } from '../components/bank/BankLaneTabs.jsx'
import { loadRailOpen, saveRailOpen, railIsColumn, passesButtonLabel } from '../components/bank/bankLayout.js'
import TrainingReadiness from '../components/dataset/TrainingReadiness.jsx'
import useOllamaFence from '../hooks/useOllamaFence.js'
import { useCanvasImageImprove } from '../hooks/useCanvasImageImprove.js'
import { useRestoreImproveSettings } from '../hooks/useRestoreImproveSettings.js'
import OllamaFenceNotice from '../components/common/OllamaFenceNotice.jsx'
import { GraphCard, CheckpointPill } from '../components/dataset/lineageNodes.jsx'
import { LineageEdgeDefs, LineageEdges } from '../components/dataset/lineageEdges.jsx'
import { buildLineageGraph } from '../utils/lineageGraph.js'
import { clampPopoverToViewport, popoverHeight } from './hostPopover.js'
import { isAbort, saveUrlAsFile } from '../utils/fileSave.js'

export function configureHostRuntime() {
  configureRuntimeServices({
    library: { libraryUrl, openLibraryItem, profileKey, profiles, rowKey, ProfileBar, ProfileChip },
    canvas: canvasServices, useToast, HelpBadge, FolderCategoryFields, requestHelpTip, GlobalModelPicker, installActionLabel,
    useFocusTrap, useCapabilities, localEngineUnavailableReason, postJsonResult, hasContributions, useSliderLock, controlHeight, paginate,
    ui: { H3LoraPicker, Card, SecretField, TextField, StatusBadge, ResetToDefault, EngineCard, SettingsLink,
      PexelsAttribution, InstallRunner, KleinModelSetting, PromptOverrideField, PluginSlot, LocationEditor,
      FolderPickerField, GuideInfoDot, GeneratedImageLightbox, SliderLock, StudioActionBar,
      Stat, Chip, FilterGroup, GroupLabel, PassButton, BankLaneTabs, Pagination },
    training: { TrainingProgress, BaseModelChip, DatasetVersionChip, RunIdChip,
      UseDatasetCaptionsButton, RunsHub, RunsHubContent, FullArtifactStatus, RunStatusBadge,
      timeAgo, famLabel, AutoRetryBadges, RecipeWarning, checkpointHref,
      postWithConfirmations, RETRY_CONFIRMABLE_REFUSALS, TrainingReadiness },
    links: { vastReferralId: VAST_REFERRAL_ID, vastUrl, vastSignupUrl, VastLink, VastReferralDisclosure },
    inference: { improveEngine, availableImproveEngines, improvementAvailable, useOllamaFence, useCanvasImageImprove, useRestoreImproveSettings, OllamaFenceNotice },
    lineage: { GraphCard, CheckpointPill, LineageEdgeDefs, LineageEdges,
      buildLineageGraph, clampPopoverToViewport, popoverHeight },
    files: { isAbort, saveUrlAsFile },
    bank: { loadRailOpen, saveRailOpen, railIsColumn, passesButtonLabel, laneTabClass },
  })
}
