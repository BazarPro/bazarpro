import { useEffect, useRef, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Check, Loader2, Sparkles } from 'lucide-react';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import { useFeatureFlags } from '../../../../hooks/useFeatureFlags';
import { isCategoryAllowed } from '../../../../shared/categoryTree';
import { cn } from '../../../../lib/utils';
import { categoryName } from '../../../../i18n/categories';
import { suggestionsFrom, type Suggestion } from '../../../../lib/photoSuggestions/suggest';
import { VOCABULARY } from '../../../../lib/photoSuggestions/vocabulary';

/** Set once someone used the suggestions: the model is in their cache, later photos go straight in. */
const USED_KEY = 'bazarpro.photoSuggestions.used';

function readUsed(): boolean {
  try {
    return localStorage.getItem(USED_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberUsed() {
  try {
    localStorage.setItem(USED_KEY, '1');
  } catch {
    // Private mode: they get the button again next time
  }
}

/**
 * Whoever saves data in the browser is asked before the first download (about 40 MB); everyone
 * else gets it with the form, so the suggestions are there right after the photo.
 */
function savesData(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !!connection?.saveData;
}

type Recognition = typeof import('../../../../lib/photoSuggestions/recognize');
let recognition: Promise<Recognition> | undefined;

/** The code around the model, once for the form and the photo; a failed load is tried again. */
function loadRecognition(): Promise<Recognition> {
  recognition ??= import('../../../../lib/photoSuggestions/recognize').catch((error: unknown) => {
    recognition = undefined;
    throw error;
  });
  return recognition;
}

const supported = typeof WebAssembly === 'object' && typeof createImageBitmap === 'function';

type State =
  | { status: 'idle' }
  | { status: 'working' }
  | { status: 'done'; probabilities: number[] }
  | { status: 'failed' };

/**
 * Suggests what the newest photo shows: a name and a category, one tap each. Recognised on
 * the device (see lib/photoSuggestions), by itself: the model loads as soon as the form opens.
 * Admins switch it off as a whole (is_photo_suggestions_enabled), then nothing is loaded.
 * `bazaars`: the chosen bazaars; only categories all of them take are suggested.
 * `fixed`: title and category cannot change, nothing to suggest.
 * `files`: the new photos, where the form does not keep them as `imageFiles`.
 * `hint`: before the first photo, say what a photo is good for (new items, photos first).
 */
export function MyProductPhotoSuggestions({
  bazaars = [],
  fixed = false,
  files: givenFiles,
  hint = false,
}: {
  bazaars?: { categories?: string[] }[];
  fixed?: boolean;
  files?: File[];
  hint?: boolean;
}) {
  const { t, i18n } = useTranslation('seller');
  const { control, getValues, setValue } = useFormContext();
  const formFiles = useWatch({ control, name: 'imageFiles' }) as File[] | undefined;
  const files = givenFiles ?? formFiles;
  const categoryList = useQuery(api.categories.getAllCategories);
  const { isPhotoSuggestionsEnabled, isLoading: flagsLoading } = useFeatureFlags();
  const [state, setState] = useState<State>({ status: 'idle' });
  const [auto, setAuto] = useState(() => readUsed() || !savesData());
  /** Titles this component put in, so a later suggestion may replace them but not the seller's own */
  const suggestedTitles = useRef(new Set<string>());
  const analysed = useRef<File | null>(null);
  /** The suggestion tapped last */
  const [chosen, setChosen] = useState<string>();
  const categoryId = useWatch({ control, name: 'categoryId' }) as string | undefined;

  const enabled = supported && !fixed && isPhotoSuggestionsEnabled;
  const preload = enabled && auto && !flagsLoading;
  const photo = enabled ? files?.at(-1) : undefined;

  const analyse = async (file: File) => {
    analysed.current = file;
    setState({ status: 'working' });
    try {
      const { recognize } = await loadRecognition();
      const probs = await recognize(file);
      if (analysed.current !== file) return;
      rememberUsed();
      setAuto(true);
      setState({ status: 'done', probabilities: probs });
    } catch (error) {
      console.error('Photo suggestions failed:', error);
      if (analysed.current === file) setState({ status: 'failed' });
    }
  };

  useEffect(() => {
    if (!preload) return;
    void loadRecognition()
      .then((loaded) => loaded.preload())
      .catch(() => undefined);
  }, [preload]);

  // A new photo: recognised by itself
  useEffect(() => {
    setChosen(undefined);
    if (!photo) {
      analysed.current = null;
      setState({ status: 'idle' });
      return;
    }
    if (photo === analysed.current) return;
    if (auto && categoryList) void analyse(photo);
    else setState({ status: 'idle' });
  }, [photo, auto, categoryList]);

  if (!enabled) return null;
  if (!photo) {
    return hint ? (
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Sparkles className="h-4 w-4 shrink-0 text-primary" />
        {t('form.photoSuggestTeaser')}
      </p>
    ) : null;
  }

  // The chosen bazaars can change during or after recognition. Reuse the scores.
  const suggestions =
    state.status === 'done'
      ? suggestionsFrom(state.probabilities, VOCABULARY, categoryList ?? [], (id) =>
          bazaars.every((event) => isCategoryAllowed(id, event.categories, categoryList))
        )
      : [];
  const english = i18n.resolvedLanguage === 'en';
  const apply = (suggestion: Suggestion) => {
    const title = english ? suggestion.en : suggestion.title;
    const current = String(getValues('title') ?? '').trim();
    if (!current || suggestedTitles.current.has(current)) {
      setValue('title', title, { shouldDirty: true, shouldValidate: true });
      suggestedTitles.current.add(title);
    }
    setChosen(suggestion.title);
    if (suggestion.categoryId) {
      setValue('categoryId', suggestion.categoryId, { shouldDirty: true, shouldValidate: true });
    }
  };

  return (
    <div className="rounded-lg border border-dashed p-3 text-sm" aria-live="polite">
      {state.status === 'idle' && (
        <button
          type="button"
          onClick={() => void analyse(photo)}
          disabled={!categoryList}
          className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4" />
          {t('form.photoSuggest')}
        </button>
      )}
      {state.status === 'working' && (
        <p className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t('form.photoSuggestWorking')}
        </p>
      )}
      {state.status === 'failed' && (
        <p className="text-muted-foreground">{t('form.photoSuggestFailed')}</p>
      )}
      {state.status === 'done' && suggestions.length === 0 && (
        <p className="text-muted-foreground">{t('form.photoSuggestNone')}</p>
      )}
      {state.status === 'done' && suggestions.length > 0 && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <Sparkles className="h-4 w-4 text-primary" />
            {t('form.photoSuggestions')}
          </p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((suggestion) => {
              const category = categoryList?.find((c) => c._id === suggestion.categoryId);
              const name = english ? suggestion.en : suggestion.title;
              // Until another one is tapped or another category chosen; the title may be refined
              const active =
                chosen === suggestion.title &&
                (!suggestion.categoryId || suggestion.categoryId === categoryId);
              return (
                <button
                  key={suggestion.title}
                  type="button"
                  aria-label={category ? `${name} (${categoryName(category)})` : name}
                  aria-pressed={active}
                  onClick={() => apply(suggestion)}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-left hover:border-primary hover:bg-primary/5',
                    active && 'border-primary bg-primary/10 ring-1 ring-primary'
                  )}
                >
                  {active && <Check aria-hidden className="size-4 text-primary" />}
                  <span className="font-medium">{name}</span>
                  {category && (
                    <span className="text-xs text-muted-foreground">{categoryName(category)}</span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">{t('form.photoSuggestHint')}</p>
        </div>
      )}
    </div>
  );
}
