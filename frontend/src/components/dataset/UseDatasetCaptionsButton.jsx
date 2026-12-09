import { pickDatasetCaptions, keptCaptions, prefixCaptionTrigger } from '../../utils/datasetCaptions';
import { Dices } from 'lucide-react';
import { btnClass } from '../common/controls';

/** 🎲 Fill the Preview-prompts textarea with real captions from this dataset.
 *
 * The generic defaults describe nobody, so the preview images a run renders
 * every N steps show a subject that has nothing to do with the one being
 * trained. This draws from the text the dataset already carries about its own
 * kept images.
 *
 * Character and concept prompts use the training caption format with the
 * dataset trigger first. Style prompts and datasets with a blank trigger use
 * the drawn captions as-is.
 *
 * It replaces the textarea rather than appending: clicking again is a NEW draw,
 * which is what makes it usable as a re-roll instead of a one-shot that piles
 * lines up past the panel's own maximum.
 *
 * A top-level component, not inline JSX, for the reason spelled out above
 * DenseBasePicker: it is used from both the LoRA lane and the full-model lane,
 * and the full-model one is unreachable for a test (that mode is entered from
 * an effect, and effects do not run under renderToStaticMarkup). As its own
 * component both call sites render markup a test can actually execute. */
export function UseDatasetCaptionsButton({
  images = [], max = 5, onPick = null, disabled = false, className = '',
  trigger = '', withTrigger = true,
}) {
  const available = keptCaptions(images).length;
  const limit = Math.max(0, Math.min(5, Number(max) || 0));
  const blocked = disabled || available === 0 || limit === 0;
  const title = available === 0
    ? 'No captions yet · caption this dataset\'s kept images first.'
    : limit === 0
      ? 'This recipe accepts no preview prompts.'
      : `Fill with up to ${Math.min(limit, available)} random caption${
        Math.min(limit, available) === 1 ? '' : 's'} from this dataset · click again for a new draw.`;
  return (
    <button type="button" disabled={blocked} title={title}
      aria-label="Use dataset captions as preview prompts"
      onClick={() => {
        if (blocked) return;
        const prefix = withTrigger ? trigger : '';
        onPick?.(pickDatasetCaptions(images, limit)
          .map((caption) => prefixCaptionTrigger(caption, prefix))
          .join('\n'));
      }}
      className={`${btnClass()} self-start disabled:cursor-not-allowed ${className}`}>
      <Dices aria-hidden="true" className="h-4 w-4 shrink-0" />Use Dataset Captions
    </button>
  );
}
