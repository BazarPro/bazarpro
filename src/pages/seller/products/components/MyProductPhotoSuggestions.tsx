import { useEffect, useRef, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Loader2, Sparkles } from 'lucide-react';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import { useFeatureFlags } from '../../../../hooks/useFeatureFlags';
import { isCategoryAllowed } from '../../../../shared/categoryTree';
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

const supported = typeof WebAssembly === 'object' && typeof createImageBitmap === 'function';

type State =
  | { status: 'idle' }
  | { status: 'working' }
  | { status: 'done'; suggestions: Suggestion[] }
  | { status: 'failed' };

/**
 * Suggests what the newest photo shows: a name and a category, one tap each. Recognised on
 * the device (see lib/photoSuggestions); the first time only on request, as it loads the
 * model (about 40 MB with the runtime), after that by itself.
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
  const { isPhotoSuggestionsEnabled } = useFeatureFlags();
  const [state, setState] = useState<State>({ status: 'idle' });
  const [auto, setAuto] = useState(readUsed);
  /** Titles this component put in, so a later suggestion may replace them but not the seller's own */
  const suggestedTitles = useRef(new Set<string>());
  const analysed = useRef<File | null>(null);

  const photo = files?.at(-1);

  const analyse = async (file: File) => {
    analysed.current = file;
    setState({ status: 'working' });
    try {
      const { recognize } = await import('../../../../lib/photoSuggestions/recognize');
      const probs = await recognize(file);
      if (analysed.current !== file) return;
      rememberUsed();
      setAuto(true);
      const restricting = bazaars.filter((event) => (event.categories?.length ?? 0) > 0);
      const isAllowed = (id: string) =>
        restricting.every((event) => isCategoryAllowed(id, event.categories, categoryList));
      setState({
        status: 'done',
        suggestions: suggestionsFrom(probs, VOCABULARY, categoryList ?? [], isAllowed),
      });
    } catch (error) {
      console.error('Photo suggestions failed:', error);
      if (analysed.current === file) setState({ status: 'failed' });
    }
  };

  // A new photo: recognised by itself once the seller has used it before
  useEffect(() => {
    if (!photo) {
      analysed.current = null;
      setState({ status: 'idle' });
      return;
    }
    if (photo === analysed.current) return;
    if (auto && categoryList && isPhotoSuggestionsEnabled) void analyse(photo);
    else setState({ status: 'idle' });
    // analyse only reads the latest props
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo, auto, categoryList, isPhotoSuggestionsEnabled]);

  if (!supported || fixed || !isPhotoSuggestionsEnabled) return null;
  if (!photo) {
    return hint ? (
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Sparkles className="h-4 w-4 shrink-0 text-primary" />
        {t('form.photoSuggestTeaser')}
      </p>
    ) : null;
  }

  const english = i18n.resolvedLanguage === 'en';
  const apply = (suggestion: Suggestion) => {
    const title = english ? suggestion.en : suggestion.title;
    const current = String(getValues('title') ?? '').trim();
    if (!current || suggestedTitles.current.has(current)) {
      setValue('title', title, { shouldDirty: true, shouldValidate: true });
      suggestedTitles.current.add(title);
    }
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
      {state.status === 'done' && state.suggestions.length === 0 && (
        <p className="text-muted-foreground">{t('form.photoSuggestNone')}</p>
      )}
      {state.status === 'done' && state.suggestions.length > 0 && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <Sparkles className="h-4 w-4 text-primary" />
            {t('form.photoSuggestions')}
          </p>
          <div className="flex flex-wrap gap-2">
            {state.suggestions.map((suggestion) => {
              const category = categoryList?.find((c) => c._id === suggestion.categoryId);
              const name = english ? suggestion.en : suggestion.title;
              return (
                <button
                  key={suggestion.title}
                  type="button"
                  aria-label={category ? `${name} (${categoryName(category)})` : name}
                  onClick={() => apply(suggestion)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-left hover:border-primary hover:bg-primary/5"
                >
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
