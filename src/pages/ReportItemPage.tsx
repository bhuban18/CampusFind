import React, { useMemo, useRef, useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import { CAMPUS_ZONES } from '../data/campusZones';
import {
  analyzeUploadedPhoto,
} from '../services/aiMatching';
import { createReportAndRunFirestoreMatching } from '../services/firestoreCampus';
import {
  CampusItem,
  ITEM_CATEGORIES,
  ItemCategory,
  MatchNotification,
  PageRoute,
  PersistedAppState,
  PotentialMatchPair,
  UserAccount,
  VisualAnalysisProfile,
} from '../types';

export interface FirestoreSubmitReportResult {
  item: CampusItem;
  matches: PotentialMatchPair[];
  notifications: MatchNotification[];
  matchingStatus: 'matched' | 'no_match' | 'no_candidates' | 'error';
  matchingError?: string;
  state: PersistedAppState;
}

interface ReportItemPageProps {
  mode: 'lost' | 'found';
  currentUser: UserAccount;
  allItems: CampusItem[];
  onNavigate: (
    route: PageRoute,
    opts?: { matchId?: string; itemId?: string }
  ) => void;
  onReportCreated: (result: FirestoreSubmitReportResult) => void;
  onShowToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

const TIME_FRAMES = [
  'Morning (08:00 AM – 12:00 PM)',
  'Afternoon (12:00 PM – 04:00 PM)',
  'Evening (04:00 PM – 08:00 PM)',
  'Night / Late Hours (08:00 PM – 06:00 AM)',
  'Unsure / Past 48 Hours',
];

async function prepareImageDataUrl(file: File): Promise<{
  dataUrl: string;
  mimeType: string;
  byteInfo: string;
}> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Unable to read image file.'));
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });

  // Preserve smaller images (<= 180 KB) byte-for-byte so identical re-uploads stay hash-identical
  if (file.size <= 180 * 1024 && rawDataUrl.length <= 260000) {
    return {
      dataUrl: rawDataUrl,
      mimeType: file.type || 'image/jpeg',
      byteInfo: `${(file.size / 1024).toFixed(0)} KB • Ready for AI visual matching`,
    };
  }

  // Deterministically downscale larger camera uploads to fit safely in Firestore documents (<= 350 KB)
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const dims = [640, 520, 420];
      const qualities = [0.78, 0.62, 0.48];
      let chosen = '';
      let chosenW = img.width;
      let chosenH = img.height;

      for (const maxDim of dims) {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.drawImage(img, 0, 0, w, h);
        for (const q of qualities) {
          const candidate = canvas.toDataURL('image/jpeg', q);
          chosen = candidate;
          chosenW = w;
          chosenH = h;
          if (candidate.length <= 260000) {
            const approxKb = Math.round((candidate.length * 3) / 4 / 1024);
            resolve({
              dataUrl: candidate,
              mimeType: 'image/jpeg',
              byteInfo: `Optimized to ${approxKb} KB (${w}×${h}) • Ready for AI matching`,
            });
            return;
          }
        }
      }

      if (chosen && chosen.length <= 340000) {
        const approxKb = Math.round((chosen.length * 3) / 4 / 1024);
        resolve({
          dataUrl: chosen,
          mimeType: 'image/jpeg',
          byteInfo: `Optimized to ${approxKb} KB (${chosenW}×${chosenH}) • Ready for AI matching`,
        });
      } else {
        reject(new Error('Image is too large to store after compression. Please select a smaller photo.'));
      }
    };
    img.onerror = () => reject(new Error('Unable to process selected photograph.'));
    img.src = rawDataUrl;
  });
}

export const ReportItemPage: React.FC<ReportItemPageProps> = ({
  mode,
  currentUser,
  allItems,
  onNavigate,
  onReportCreated,
  onShowToast,
}) => {
  const isLost = mode === 'lost';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [itemTitle, setItemTitle] = useState('');
  const [category, setCategory] = useState<ItemCategory | ''>('');
  const [description, setDescription] = useState('');
  const [campusZone, setCampusZone] = useState('');
  const [specificSpot, setSpecificSpot] = useState('');
  const [dateISO, setDateISO] = useState(() => new Date().toISOString().slice(0, 10));
  const [timeFrame, setTimeFrame] = useState(TIME_FRAMES[1]);
  const [confidentialProof, setConfidentialProof] = useState('');
  const [handoverPref, setHandoverPref] = useState<
    'security_desk' | 'library_counter' | 'direct_supervised'
  >('security_desk');

  const [uploadedPreview, setUploadedPreview] = useState<string>('');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadedFileMeta, setUploadedFileMeta] = useState<string>('');
  const [uploadedMimeType, setUploadedMimeType] = useState<string>('image/jpeg');
  const [extractedVisualAnalysis, setExtractedVisualAnalysis] = useState<
    VisualAnalysisProfile | undefined
  >(undefined);

  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [photoAiStatus, setPhotoAiStatus] = useState<'none' | 'analyzed' | 'unavailable'>('none');
  const [photoNotice, setPhotoNotice] = useState<string>('');
  const [validationError, setValidationError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);

  const liveOppositeCandidates = useMemo(() => {
    const targetType = isLost ? 'found' : 'lost';
    return allItems
      .filter((item) => item.type === targetType && item.status !== 'Returned')
      .filter((item) => (!category ? true : item.category === category))
      .slice(0, 3);
  }, [allItems, isLost, category]);

  const handleFileSelected = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onShowToast('Please upload a JPG, PNG, or WEBP image file.', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onShowToast('Image must be 10 MB or smaller.', 'error');
      return;
    }
    try {
      const prepared = await prepareImageDataUrl(file);
      setUploadedPreview(prepared.dataUrl);
      setUploadedFileName(file.name);
      setUploadedMimeType(prepared.mimeType);
      setUploadedFileMeta(prepared.byteInfo);
      setExtractedVisualAnalysis(undefined);
      setPhotoAiStatus('none');
      setPhotoNotice('');
      setValidationError('');
    } catch (err: unknown) {
      onShowToast(
        err instanceof Error ? err.message : 'Unable to read selected photograph.',
        'error'
      );
    }
  };

  const handleAnalyzeWithGemini = async () => {
    if (!uploadedPreview || !uploadedPreview.startsWith('data:image/')) {
      onShowToast('Upload a photograph from your device first to run Gemini vision analysis.', 'info');
      return;
    }
    setAnalyzingPhoto(true);
    setPhotoNotice('');
    try {
      const res = await analyzeUploadedPhoto(
        uploadedPreview,
        uploadedMimeType,
        uploadedFileName || 'item.jpg'
      );
      if (res.suggestedTitle && !itemTitle.trim()) {
        setItemTitle(res.suggestedTitle);
      }
      if (res.category && ITEM_CATEGORIES.includes(res.category as ItemCategory) && !category) {
        setCategory(res.category as ItemCategory);
      }
      if (res.description && !description.trim()) {
        setDescription(res.description);
      }
      if (res.visualAnalysis) {
        setExtractedVisualAnalysis(res.visualAnalysis);
      }
      setPhotoAiStatus('analyzed');
      const va = res.visualAnalysis;
      const brandModelTag =
        va && (va.brand !== 'Unknown' || va.model !== 'Unknown')
          ? `${va.brand !== 'Unknown' ? va.brand : ''} ${va.model !== 'Unknown' ? va.model : ''}`.trim()
          : res.categoryLabel;
      setUploadedFileMeta(`Gemini Vision: ${brandModelTag} • ${res.clarityLabel}`);
      if (va?.distinguishingMarks) {
        setPhotoNotice(`Visual Marks Noted: ${va.distinguishingMarks}`);
      }
      onShowToast('Gemini AI extracted visual attributes from your photo.', 'success');
    } catch (err: unknown) {
      setPhotoAiStatus('unavailable');
      const msg = err instanceof Error ? err.message : 'Gemini photo analysis unavailable.';
      setPhotoNotice(msg);
      onShowToast(msg, 'error');
    } finally {
      setAnalyzingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    setUploadedPreview('');
    setUploadedFileName('');
    setUploadedFileMeta('');
    setExtractedVisualAnalysis(undefined);
    setPhotoAiStatus('none');
    setPhotoNotice('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError('');

    if (!itemTitle.trim()) {
      setValidationError('Please enter the item name.');
      return;
    }
    if (!category) {
      setValidationError('Please select an item category.');
      return;
    }
    if (!description.trim() || description.trim().length < 10) {
      setValidationError('Please enter a clear item description (at least 10 characters).');
      return;
    }
    if (!campusZone) {
      setValidationError('Please select the Tezpur University campus location.');
      return;
    }
    if (!dateISO) {
      setValidationError('Please provide the date.');
      return;
    }
    if (!uploadedPreview) {
      setValidationError('Please upload a clear photograph of the item.');
      return;
    }

    setIsSubmitting(true);

    const formattedDate = new Date(`${dateISO}T12:00:00`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    try {
      const result = await createReportAndRunFirestoreMatching(
        {
          type: mode,
          title: itemTitle.trim(),
          category: category as ItemCategory,
          location: campusZone,
          subLocation: specificSpot.trim() || `${campusZone} Main Area`,
          dateISO,
          dateLabel: `${formattedDate} • ${timeFrame.split(' ')[0]}`,
          reportedDate: formattedDate,
          description: description.trim(),
          imageUrl: uploadedPreview,
          confidentialProof: confidentialProof.trim() || undefined,
          handoverPref,
          visualAnalysis: extractedVisualAnalysis,
        },
        currentUser,
        allItems
      );

      onReportCreated(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to submit report.';
      setValidationError(msg);
      onShowToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative w-full overflow-x-clip py-6 sm:py-8 lg:py-12">
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[720px] h-[360px] bg-secondary-container/20 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="absolute top-48 right-12 w-72 h-72 bg-tertiary-fixed-dim/15 rounded-full blur-2xl pointer-events-none -z-10" />

      <div className="max-w-4xl mx-auto px-margin-mobile sm:px-gutter">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-on-surface-variant font-label-md mb-4 sm:mb-space-md"
        >
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="hover:text-primary transition-colors flex items-center gap-1 cursor-pointer min-h-[36px]"
          >
            <span className="material-symbols-outlined text-[16px]">home</span>
            <span>Home</span>
          </button>
          <span className="material-symbols-outlined text-[14px] text-outline-variant">
            chevron_right
          </span>
          <button
            type="button"
            onClick={() => onNavigate(isLost ? 'lost-items' : 'found-items')}
            className="hover:text-primary transition-colors cursor-pointer min-h-[36px]"
          >
            {isLost ? 'Lost Items' : 'Found Items'}
          </button>
          <span className="material-symbols-outlined text-[14px] text-outline-variant">
            chevron_right
          </span>
          <span className="text-primary font-semibold">
            {isLost ? 'Report Lost Item' : 'Report Found Item'}
          </span>
        </nav>

        {/* Header */}
        <div className="mb-6 sm:mb-space-xl">
          <div className="inline-flex max-w-full items-center gap-space-xs px-3 py-1 rounded-full bg-secondary-container/40 text-on-secondary-container font-label-sm mb-space-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-secondary shrink-0" />
            <span>Tezpur University Automated Recovery Network</span>
          </div>
          <h1 className="font-display-lg text-primary tracking-tight font-bold mb-space-xs">
            {isLost ? 'Report a Lost Item' : 'Report a Found Item'}
          </h1>
          <p className="font-body-lg text-on-surface-variant max-w-2xl">
            {isLost
              ? 'Fill in the details below. Our AI visual matcher immediately compares your report against recent found items and notifies the finder if a potential match is identified.'
              : 'Thank you for helping the TU community. As the finder, you will be notified if AI suggests a matching lost item so you can review the photos and decide whether to contact the owner.'}
          </p>
        </div>

        {/* Main Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="bg-surface-container-lowest rounded-2xl shadow-[0_12px_32px_-4px_rgba(19,78,63,0.08),0_2px_6px_-1px_rgba(19,78,63,0.03)] p-4 sm:p-space-xl space-y-7 sm:space-y-space-xl"
        >
          {/* Stepper Visualizer */}
          <div className="bg-surface-container-low rounded-xl p-3 sm:p-space-md">
            <div className="grid grid-cols-3 gap-1.5 sm:gap-space-sm items-start sm:items-center text-center">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-space-xs text-primary font-label-sm sm:font-label-lg font-bold leading-tight">
                <span className="w-7 h-7 rounded-full bg-primary text-on-primary flex items-center justify-center text-label-sm shrink-0">
                  1
                </span>
                <span>Item &amp; Photo</span>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-space-xs text-primary font-label-sm sm:font-label-md font-semibold leading-tight">
                <span className="w-7 h-7 rounded-full bg-secondary text-on-secondary flex items-center justify-center text-label-sm shrink-0">
                  2
                </span>
                <span>Location &amp; Time</span>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-space-xs text-primary font-label-sm sm:font-label-md font-semibold leading-tight">
                <span className="w-7 h-7 rounded-full bg-surface-container-highest text-primary flex items-center justify-center text-label-sm font-semibold shrink-0">
                  3
                </span>
                <span>Privacy &amp; Handover</span>
              </div>
            </div>
            <div className="w-full bg-surface-container-highest h-1 rounded-full mt-space-sm overflow-hidden">
              <div className="bg-secondary h-full w-full rounded-full transition-all duration-300" />
            </div>
          </div>

          {validationError && (
            <div
              role="alert"
              className="rounded-xl bg-error-container text-on-error-container px-4 py-3 flex items-center gap-2 font-body-sm font-medium"
            >
              <span className="material-symbols-outlined text-[20px] shrink-0">error</span>
              <span>{validationError}</span>
            </div>
          )}

          {/* Section 1: Photograph Upload */}
          <div className="space-y-space-md">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="font-headline-sm text-on-surface font-semibold flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-secondary shrink-0">
                    add_a_photo
                  </span>
                  <span>Upload Item Photograph</span>
                </h2>
                <p className="font-body-sm text-on-surface-variant mt-0.5">
                  Clear photos allow side-by-side verification and AI image similarity checks.
                </p>
              </div>
              <span className="font-label-sm bg-surface-container text-on-surface-variant px-2.5 py-1 rounded-full font-medium shrink-0">
                Step 1 of 3
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileSelected(file);
              }}
            />

            {!uploadedPreview ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragActive(true);
                }}
                onDragLeave={() => setIsDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleFileSelected(file);
                }}
                className={`group relative rounded-2xl border-2 border-dashed transition-all duration-200 p-6 sm:p-space-xl flex flex-col items-center justify-center text-center cursor-pointer ${
                  isDragActive
                    ? 'bg-surface-container border-primary'
                    : 'bg-surface-container-low/60 border-outline-variant hover:bg-surface-container-low'
                }`}
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-surface-container-lowest shadow-[0_4px_16px_rgba(19,78,63,0.06)] flex items-center justify-center text-secondary group-hover:scale-105 transition-transform mb-space-sm">
                  <span className="material-symbols-outlined text-[30px] sm:text-[32px]">
                    cloud_upload
                  </span>
                </div>
                <p className="font-title-md text-on-surface font-semibold">
                  Upload or drop clear photo,{' '}
                  <span className="text-secondary underline underline-offset-2">
                    tap to choose
                  </span>
                </p>
                <p className="font-body-sm text-on-surface-variant mt-1">
                  Supports Camera, JPG, PNG, WEBP up to 10MB.
                </p>
              </div>
            ) : (
              <div className="bg-surface-container-low rounded-2xl p-3.5 sm:p-space-md space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-md">
                  <div className="flex items-start sm:items-center gap-3 sm:gap-space-md min-w-0">
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden bg-surface-container-highest shrink-0 shadow-sm">
                      <img
                        src={uploadedPreview}
                        alt="Uploaded item preview"
                        className="w-full h-full object-cover object-center"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-title-md text-on-surface font-semibold truncate max-w-full">
                          {uploadedFileName}
                        </span>
                        {photoAiStatus === 'analyzed' && (
                          <span className="font-label-sm px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-semibold">
                            Gemini AI Analyzed
                          </span>
                        )}
                      </div>
                      <p className="font-body-sm text-on-surface-variant break-words">
                        {uploadedFileMeta}
                      </p>
                      {uploadedPreview.startsWith('data:image/') && (
                        <button
                          type="button"
                          onClick={handleAnalyzeWithGemini}
                          disabled={analyzingPhoto}
                          className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary font-label-sm font-semibold hover:bg-primary-container transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]">
                            auto_awesome
                          </span>
                          <span>
                            {analyzingPhoto
                              ? 'Analyzing with Gemini...'
                              : 'Auto-Fill Details with Gemini AI'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[44px] justify-center text-on-surface-variant hover:text-primary px-3 py-2 rounded-lg bg-surface-container-lowest hover:bg-surface-container transition-colors flex items-center gap-1 font-label-md cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]">sync</span>
                      <span>Replace</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      className="min-h-[44px] justify-center text-error bg-surface-container-lowest hover:bg-error-container/30 px-3 py-2 rounded-lg transition-colors flex items-center gap-1 font-label-md cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                {photoNotice && (
                  <p className="font-label-sm text-on-tertiary-fixed-variant bg-tertiary-fixed/40 px-3 py-2 rounded-lg">
                    {photoNotice}
                  </p>
                )}
              </div>
            )}

            <div className="bg-gradient-to-r from-tertiary-fixed/30 via-tertiary-fixed/20 to-surface-container-low rounded-xl p-space-md flex items-start gap-space-sm shadow-sm">
              <span className="material-symbols-outlined text-on-tertiary-container text-[22px] shrink-0 mt-0.5">
                auto_awesome
              </span>
              <div className="space-y-0.5">
                <span className="font-label-lg text-on-tertiary-fixed font-bold flex items-center gap-1">
                  AI Matching Protocol Note
                </span>
                <p className="font-body-sm text-on-surface-variant leading-relaxed">
                  Our AI agent only suggests potential matches based on photo similarity, category,
                  location, and date. It never confirms ownership or contacts anyone automatically.
                </p>
              </div>
            </div>
          </div>

          {/* Section 2: Item Details */}
          <div className="space-y-space-md pt-space-xs">
            <h2 className="font-headline-sm text-on-surface font-semibold flex items-center gap-space-xs">
              <span className="material-symbols-outlined text-secondary">label</span>
              <span>Item Details &amp; Categorization</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-space-md">
              <div className="md:col-span-7 space-y-space-xs">
                <label
                  htmlFor="itemTitle"
                  className="font-label-lg text-on-surface font-medium block"
                >
                  Item Name <span className="text-error">*</span>
                </label>
                <input
                  id="itemTitle"
                  type="text"
                  required
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  placeholder={
                    isLost
                      ? 'e.g., Black Casio Scientific Calculator'
                      : 'e.g., Blue Stainless Steel Water Bottle (1L)'
                  }
                  className="w-full h-12 px-space-md rounded-xl bg-surface-container-low text-on-surface font-body-md placeholder:text-outline/70 focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] transition-all"
                />
              </div>

              <div className="md:col-span-5 space-y-space-xs">
                <label
                  htmlFor="itemCategory"
                  className="font-label-lg text-on-surface font-medium block"
                >
                  Category <span className="text-error">*</span>
                </label>
                <div className="relative">
                  <select
                    id="itemCategory"
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ItemCategory)}
                    className="w-full h-12 px-space-md pr-10 rounded-xl bg-surface-container-low text-on-surface font-body-md focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] appearance-none transition-all cursor-pointer"
                  >
                    <option value="">Select category...</option>
                    {ITEM_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[20px]">
                    arrow_drop_down
                  </span>
                </div>
              </div>

              <div className="md:col-span-12 space-y-space-xs">
                <label
                  htmlFor="itemDescription"
                  className="font-label-lg text-on-surface font-medium block"
                >
                  Description <span className="text-error">*</span>
                </label>
                <textarea
                  id="itemDescription"
                  required
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe color, brand, stickers, surface scratches, keychain tags, or distinctive features..."
                  className="w-full p-space-md rounded-xl bg-surface-container-low text-on-surface font-body-md placeholder:text-outline/70 focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] transition-all resize-y"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Location & Time */}
          <div className="space-y-space-md pt-space-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="font-headline-sm text-on-surface font-semibold flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-secondary shrink-0">pin_drop</span>
                  <span>{isLost ? 'Where & When Was It Lost?' : 'Where & When Was It Found?'}</span>
                </h2>
                <p className="font-body-sm text-on-surface-variant mt-0.5">
                  Pinpointing Tezpur University landmarks strengthens AI spatiotemporal matching.
                </p>
              </div>
              <span className="font-label-sm bg-surface-container text-on-surface-variant px-2.5 py-1 rounded-full font-medium shrink-0">
                Step 2 of 3
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-space-md">
              <div className="md:col-span-6 space-y-space-xs min-w-0">
                <label
                  htmlFor="campusZone"
                  className="font-label-lg text-on-surface font-medium block"
                >
                  {isLost ? 'Location Lost (TU Zone)' : 'Location Found (TU Zone)'}{' '}
                  <span className="text-error">*</span>
                </label>
                <div className="relative">
                  <select
                    id="campusZone"
                    required
                    value={campusZone}
                    onChange={(e) => setCampusZone(e.target.value)}
                    className="w-full min-w-0 h-12 px-space-md pr-10 rounded-xl bg-surface-container-low text-on-surface font-body-md focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] appearance-none transition-all cursor-pointer"
                  >
                    <option value="">Choose campus zone...</option>
                    {CAMPUS_ZONES.map((grp) => (
                      <optgroup key={grp.group} label={grp.group}>
                        {grp.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[20px]">
                    expand_more
                  </span>
                </div>
              </div>

              <div className="md:col-span-6 space-y-space-xs min-w-0">
                <label
                  htmlFor="specificSpot"
                  className="font-label-lg text-on-surface font-medium block"
                >
                  Specific Hall, Desk, or Spot
                </label>
                <input
                  id="specificSpot"
                  type="text"
                  value={specificSpot}
                  onChange={(e) => setSpecificSpot(e.target.value)}
                  placeholder="e.g., 2nd floor reading table #14"
                  className="w-full min-w-0 h-12 px-space-md rounded-xl bg-surface-container-low text-on-surface font-body-md placeholder:text-outline/70 focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] transition-all"
                />
              </div>

              <div className="md:col-span-6 space-y-space-xs min-w-0">
                <label
                  htmlFor="dateInput"
                  className="font-label-lg text-on-surface font-medium block"
                >
                  {isLost ? 'Date Lost' : 'Date Found'} <span className="text-error">*</span>
                </label>
                <input
                  id="dateInput"
                  type="date"
                  required
                  value={dateISO}
                  onChange={(e) => setDateISO(e.target.value)}
                  className="w-full min-w-0 max-w-full block h-12 px-space-md rounded-xl bg-surface-container-low text-on-surface font-body-md focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] transition-all"
                />
              </div>

              <div className="md:col-span-6 space-y-space-xs min-w-0">
                <label
                  htmlFor="timeFrame"
                  className="font-label-lg text-on-surface font-medium block"
                >
                  Approximate Time Frame
                </label>
                <div className="relative">
                  <select
                    id="timeFrame"
                    value={timeFrame}
                    onChange={(e) => setTimeFrame(e.target.value)}
                    className="w-full min-w-0 h-12 px-space-md pr-10 rounded-xl bg-surface-container-low text-on-surface font-body-md focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] appearance-none transition-all cursor-pointer"
                  >
                    {TIME_FRAMES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[20px]">
                    schedule
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: Optional Identifying Details & Handover */}
          <div className="space-y-space-md pt-space-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="font-headline-sm text-on-surface font-semibold flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-secondary shrink-0">
                    verified_user
                  </span>
                  <span>
                    {isLost
                      ? 'Optional Identifying Details & Handover'
                      : 'Optional Custody Details & Safe Handover'}
                  </span>
                </h2>
                <p className="font-body-sm text-on-surface-variant mt-0.5">
                  Personal phone numbers and emails are kept private inside the portal.
                </p>
              </div>
              <span className="font-label-sm bg-surface-container text-on-surface-variant px-2.5 py-1 rounded-full font-medium shrink-0">
                Step 3 of 3
              </span>
            </div>

            <div className="bg-surface-container-low rounded-xl p-space-md space-y-space-xs">
              <div className="flex items-center gap-space-xs text-primary font-title-md font-semibold">
                <span className="material-symbols-outlined text-secondary text-[20px]">lock</span>
                <label htmlFor="confidentialProof">
                  {isLost
                    ? 'Optional Identifying Details (Private Verification)'
                    : 'Optional Additional Details / Where Held Currently'}
                </label>
              </div>
              <p className="font-body-sm text-on-surface-variant leading-relaxed">
                {isLost
                  ? 'Hidden from public listings. Used during handover to confirm genuine ownership (e.g. engraved initials, lock-screen image, pouch contents).'
                  : 'Specify whether you are holding the item or deposited it at a campus desk (e.g., Central Library Desk or Security Gate 1).'}
              </p>
              <input
                id="confidentialProof"
                type="text"
                value={confidentialProof}
                onChange={(e) => setConfidentialProof(e.target.value)}
                placeholder={
                  isLost
                    ? 'e.g., Initials RB inside battery cover; sticker on back'
                    : 'e.g., Deposited at Central Library ground circulation desk'
                }
                className="w-full h-12 px-space-md rounded-xl bg-surface-container-lowest text-on-surface font-body-md placeholder:text-outline/70 focus:outline-none focus:shadow-[0_0_0_2px_#134e3f] transition-all"
              />
            </div>

            <div className="space-y-space-xs pt-space-xs">
              <span className="font-label-lg text-on-surface font-semibold block">
                Preferred Safe Handover Zone
              </span>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-space-sm pt-1">
                {[
                  {
                    val: 'security_desk' as const,
                    icon: 'shield',
                    title: 'Campus Security Gate 1',
                    desc: 'Official 24/7 custody desk with logging register.',
                  },
                  {
                    val: 'library_counter' as const,
                    icon: 'local_library',
                    title: 'Central Library Counter',
                    desc: 'Ground floor circulation desk during library hours.',
                  },
                  {
                    val: 'direct_supervised' as const,
                    icon: 'handshake',
                    title: 'Supervised Campus Meetup',
                    desc: 'Public daytime handover at SAC or Dept. Office.',
                  },
                ].map((opt) => {
                  const active = handoverPref === opt.val;
                  return (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setHandoverPref(opt.val)}
                      className={`text-left flex flex-col p-space-md rounded-xl transition-all cursor-pointer ${
                        active
                          ? 'bg-surface-container-lowest shadow-[0_0_0_2px_#134e3f]'
                          : 'bg-surface-container-low hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-space-xs">
                        <span className="material-symbols-outlined text-secondary text-[22px]">
                          {opt.icon}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center ${
                            active ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest'
                          }`}
                        >
                          {active && (
                            <span className="material-symbols-outlined text-[13px]">check</span>
                          )}
                        </span>
                      </div>
                      <span className="font-title-md text-on-surface font-semibold">
                        {opt.title}
                      </span>
                      <span className="font-body-sm text-on-surface-variant mt-1 leading-snug">
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Actions & Identity Banner */}
          <div className="pt-space-md space-y-space-md">
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-space-md">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="w-full sm:w-auto min-h-[46px] px-space-lg py-3 rounded-xl bg-surface-container text-on-surface-variant hover:text-primary hover:bg-surface-container-high font-label-lg font-semibold transition-all flex items-center justify-center gap-space-xs cursor-pointer"
              >
                <span>Cancel</span>
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto min-h-[46px] px-6 sm:px-space-xl py-3.5 rounded-xl bg-primary text-on-primary hover:bg-primary-container font-label-lg font-bold shadow-[0_8px_24px_-4px_rgba(19,78,63,0.35)] transition-all flex items-center justify-center gap-space-xs disabled:opacity-70 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <span className="material-symbols-outlined text-[18px] animate-spin">
                      refresh
                    </span>
                    <span>Saving &amp; Running AI Matcher...</span>
                  </>
                ) : (
                  <>
                    <span>{isLost ? 'Submit Lost Item Report' : 'Submit Found Item Report'}</span>
                    <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </>
                )}
              </button>
            </div>

            <div className="bg-surface-container-low rounded-xl px-space-md py-space-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-space-sm font-label-sm text-on-surface-variant">
              <div className="flex items-start sm:items-center gap-space-xs min-w-0">
                <span className="material-symbols-outlined text-secondary text-[18px] shrink-0">
                  verified
                </span>
                <span className="break-words">
                  Submitting as: <strong>{currentUser.name}</strong> ({currentUser.rollNo} •{' '}
                  {currentUser.department})
                </span>
              </div>
              <div className="flex items-center gap-1 text-outline shrink-0">
                <span className="material-symbols-outlined text-[14px]">lock</span>
                <span>Verified @tezu.ac.in Session</span>
              </div>
            </div>
          </div>
        </form>

        {/* Live Scanner Preview Widget */}
        <div className="mt-8 sm:mt-space-xl bg-surface-container-lowest rounded-2xl p-4 sm:p-space-lg shadow-[0_4px_20px_-2px_rgba(19,78,63,0.06)] space-y-space-md">
          <div className="flex items-center justify-between flex-wrap gap-space-sm">
            <div className="flex items-center gap-space-xs">
              <span className="w-2.5 h-2.5 rounded-full bg-secondary animate-ping shrink-0" />
              <span className="font-title-md text-primary font-bold">
                Opposite-Type Campus Listings Preview
              </span>
            </div>
            <span className="font-label-sm text-on-secondary-container bg-secondary-container/50 px-3 py-1 rounded-full font-semibold tabular-nums">
              {liveOppositeCandidates.length} active {isLost ? 'found' : 'lost'} candidate(s)
              {category ? ` in ${category}` : ''}
            </span>
          </div>

          {liveOppositeCandidates.length === 0 ? (
            <div className="rounded-xl bg-surface-container-low p-space-md text-center font-body-sm text-on-surface-variant">
              No active {isLost ? 'found' : 'lost'} reports match this filter yet. Your report and
              photograph will still be checked against all active campus reports across every
              category upon submission.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-space-md">
              {liveOppositeCandidates.map((cand) => (
                <div
                  key={cand.id}
                  onClick={() => onNavigate('item-details', { itemId: cand.id })}
                  className="bg-surface-container-low rounded-xl p-space-sm space-y-space-xs group hover:bg-surface-container transition-colors cursor-pointer min-w-0"
                >
                  <div className="relative w-full h-36 sm:h-32 rounded-lg overflow-hidden bg-surface-container-highest">
                    <ResilientImage
                      src={cand.imageUrl}
                      alt={cand.title}
                      className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                      fallbackTitle={cand.title}
                    />
                    <span className="absolute top-2 right-2 max-w-[calc(100%-1rem)] truncate bg-primary text-on-primary font-label-sm px-2 py-0.5 rounded-full font-bold">
                      {cand.category}
                    </span>
                  </div>
                  <div className="pt-1 min-w-0">
                    <p className="font-label-sm text-secondary font-semibold uppercase tracking-wider truncate">
                      {cand.location}
                    </p>
                    <h4 className="font-title-md text-on-surface font-semibold truncate">
                      {cand.title}
                    </h4>
                    <p className="font-body-sm text-on-surface-variant truncate">{cand.dateLabel}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
