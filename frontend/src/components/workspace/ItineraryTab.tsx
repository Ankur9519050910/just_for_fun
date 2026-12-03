import React, { useState } from 'react';
import {
  Calendar,
  MapPin,
  Landmark,
  Utensils,
  Zap,
  Waves,
  Eye,
  Plus,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  ShieldCheck,
  Check,
  X,
  AlertCircle
} from 'lucide-react';
import {
  DayItinerary,
  ItineraryActivityItem,
  BudgetOptimizationResult
} from '../../types/trip';
import { tripsApi } from '../../api/tripsApi';

interface ItineraryTabProps {
  itinerary: DayItinerary[];
  tripId?: string;
  currency?: string;
  onItineraryMutated?: (days: DayItinerary[], budget: BudgetOptimizationResult) => void;
}

const CATEGORIES = ['SIGHTSEEING', 'HERITAGE', 'DINING', 'ADVENTURE', 'RELAXATION', 'TRANSIT'];

export const ItineraryTab: React.FC<ItineraryTabProps> = ({
  itinerary,
  tripId,
  currency = 'INR',
  onItineraryMutated
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add Activity Form State
  const [addingDay, setAddingDay] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCost, setNewCost] = useState('0');
  const [newDuration, setNewDuration] = useState('90');
  const [newCategory, setNewCategory] = useState('SIGHTSEEING');

  // Edit Activity Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCost, setEditCost] = useState('0');
  const [editDuration, setEditDuration] = useState('90');
  const [editCategory, setEditCategory] = useState('SIGHTSEEING');

  // Regeneration confirmation modal state
  const [regenConfirmDay, setRegenConfirmDay] = useState<number | null>(null);

  const currencySymbol = currency === 'INR' ? '₹' : `${currency} `;

  if (!itinerary || itinerary.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center bg-slate-900/40 rounded-2xl border border-slate-800">
        <div className="w-12 h-12 rounded-2xl bg-teal-500/10 text-teal-400 flex items-center justify-center mb-3">
          <Calendar className="w-6 h-6" />
        </div>
        <h4 className="text-sm font-semibold text-slate-200">No Itinerary Generated Yet</h4>
        <p className="text-xs text-slate-400 mt-1 max-w-sm">
          Once the autonomous travel agent finishes researching flights and hotels, your day-by-day geographically clustered plan will appear here.
        </p>
      </div>
    );
  }

  const getCategoryIcon = (category: string) => {
    const cat = category.toUpperCase();
    if (cat === 'HERITAGE') return <Landmark className="w-3.5 h-3.5 text-amber-400" />;
    if (cat === 'DINING') return <Utensils className="w-3.5 h-3.5 text-emerald-400" />;
    if (cat === 'ADVENTURE') return <Zap className="w-3.5 h-3.5 text-rose-400" />;
    if (cat === 'RELAXATION') return <Waves className="w-3.5 h-3.5 text-cyan-400" />;
    if (cat === 'SIGHTSEEING') return <Eye className="w-3.5 h-3.5 text-indigo-400" />;
    return <MapPin className="w-3.5 h-3.5 text-teal-400" />;
  };

  const getTimeSlotColor = (slot: string) => {
    switch (slot) {
      case 'MORNING':
        return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
      case 'AFTERNOON':
        return 'bg-orange-500/10 text-orange-400 border-orange-500/20';
      case 'EVENING':
        return 'bg-purple-500/10 text-purple-400 border-purple-500/20';
      case 'NIGHT':
        return 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20';
      default:
        return 'bg-teal-500/10 text-teal-400 border-teal-500/20';
    }
  };

  const handleAddSubmit = async (e: React.FormEvent, dayNumber: number) => {
    e.preventDefault();
    if (!tripId || !newTitle.trim() || !newLocation.trim()) return;
    setErrorMsg(null);
    setBusyKey(`add_${dayNumber}`);
    try {
      const res = await tripsApi.addActivity(tripId, {
        dayNumber,
        title: newTitle.trim(),
        locationName: newLocation.trim(),
        description: newDesc.trim() || `${newTitle.trim()} at ${newLocation.trim()}`,
        estimatedCost: Math.max(0, Number(newCost) || 0),
        durationMins: Math.max(15, parseInt(newDuration, 10) || 90),
        category: newCategory
      });
      onItineraryMutated?.(res.days, res.budgetBreakdown);
      setAddingDay(null);
      setNewTitle('');
      setNewLocation('');
      setNewDesc('');
      setNewCost('0');
      setNewDuration('90');
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to add activity');
    } finally {
      setBusyKey(null);
    }
  };

  const startEditing = (act: ItineraryActivityItem) => {
    if (!act.id) return;
    setEditingId(act.id);
    setEditTitle(act.title);
    setEditLocation(act.locationName);
    setEditDesc(act.description);
    setEditCost(String(act.estimatedCost || 0));
    setEditDuration(String(act.durationMins || 90));
    setEditCategory(act.category || 'SIGHTSEEING');
  };

  const handleEditSave = async (activityId: string) => {
    if (!tripId || !editTitle.trim() || !editLocation.trim()) return;
    setErrorMsg(null);
    setBusyKey(`edit_${activityId}`);
    try {
      const res = await tripsApi.updateActivity(tripId, activityId, {
        title: editTitle.trim(),
        locationName: editLocation.trim(),
        description: editDesc.trim(),
        estimatedCost: Math.max(0, Number(editCost) || 0),
        durationMins: Math.max(15, parseInt(editDuration, 10) || 90),
        category: editCategory
      });
      onItineraryMutated?.(res.days, res.budgetBreakdown);
      setEditingId(null);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to update activity');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleApprove = async (act: ItineraryActivityItem) => {
    if (!tripId || !act.id) return;
    setErrorMsg(null);
    setBusyKey(`approve_${act.id}`);
    try {
      const res = await tripsApi.updateActivity(tripId, act.id, {
        isApproved: !act.isApproved
      });
      onItineraryMutated?.(res.days, res.budgetBreakdown);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to update approval status');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (activityId: string) => {
    if (!tripId) return;
    setErrorMsg(null);
    setBusyKey(`del_${activityId}`);
    try {
      const res = await tripsApi.deleteActivity(tripId, activityId);
      onItineraryMutated?.(res.days, res.budgetBreakdown);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to delete activity');
    } finally {
      setBusyKey(null);
    }
  };

  const handleReorder = async (activityId: string, targetDayNumber: number, targetIndex: number) => {
    if (!tripId) return;
    setErrorMsg(null);
    setBusyKey(`move_${activityId}`);
    try {
      const res = await tripsApi.reorderActivity(tripId, {
        activityId,
        targetDayNumber,
        targetIndex
      });
      onItineraryMutated?.(res.days, res.budgetBreakdown);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to reorder activity');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRegenerateDay = async (
    dayNumber: number,
    overwriteApproved = false,
    confirmOverwriteApproved = false
  ) => {
    if (!tripId) return;
    setErrorMsg(null);
    setBusyKey(`regen_${dayNumber}`);
    try {
      const res = await tripsApi.regenerateDay(tripId, dayNumber, {
        overwriteApproved,
        confirmOverwriteApproved
      });
      onItineraryMutated?.(res.days, res.budgetBreakdown);
      setRegenConfirmDay(null);
    } catch (err: any) {
      if (err?.response?.status === 409) {
        setRegenConfirmDay(dayNumber);
      } else {
        setErrorMsg(err?.response?.data?.error?.message || 'Failed to regenerate day');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const isEditable = Boolean(tripId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-400" />
            <span>Interactive Day-by-Day Itinerary</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {isEditable
              ? 'Add, edit, reorder, approve, or regenerate individual days — changes sync with Map & Budget'
              : 'Optimized for minimal intra-day transit times and realistic travel pacing'}
          </p>
        </div>
        <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-teal-500/10 text-teal-300 border border-teal-500/20">
          {itinerary.length} Days Planned
        </span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-400 hover:text-rose-200">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="space-y-6">
        {itinerary.map((day) => {
          const hasApproved = day.activities.some((a) => a.isApproved);

          return (
            <div
              key={day.dayNumber}
              className="rounded-2xl bg-slate-900/60 border border-slate-800 overflow-hidden shadow-lg shadow-black/20"
            >
              {/* Day Header */}
              <div className="p-4 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-teal-500/10 text-teal-300 font-bold text-sm flex items-center justify-center border border-teal-500/20">
                    D{day.dayNumber}
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">{day.theme}</h4>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                      <span>{day.date}</span>
                      <span>•</span>
                      <span className="text-teal-400 font-medium">{day.geographicCluster}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {isEditable && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAddingDay(addingDay === day.dayNumber ? null : day.dayNumber)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-300 text-[11px] font-semibold border border-slate-700 transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `regen_${day.dayNumber}`}
                        onClick={() => {
                          if (hasApproved) {
                            setRegenConfirmDay(day.dayNumber);
                          } else {
                            handleRegenerateDay(day.dayNumber, false, false);
                          }
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold border border-slate-700 transition-colors disabled:opacity-50"
                        title="Regenerate this day"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${busyKey === `regen_${day.dayNumber}` ? 'animate-spin' : ''}`}
                        />
                        <span>Regenerate</span>
                      </button>
                    </div>
                  )}

                  <div className="text-right">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                      Est. Day Spend
                    </span>
                    <span className="text-xs font-bold text-emerald-400">
                      {day.dayTotalCost > 0
                        ? `${currencySymbol}${day.dayTotalCost.toLocaleString('en-IN')}`
                        : 'Included / Free'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Approved Activity Protection Prompt */}
              {regenConfirmDay === day.dayNumber && (
                <div className="p-3.5 bg-amber-500/10 border-b border-amber-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-200">
                    Day {day.dayNumber} has approved activities. Preserve approved items or overwrite all?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRegenerateDay(day.dayNumber, false, false)}
                      className="px-2.5 py-1 rounded-lg bg-teal-500 text-slate-950 font-semibold hover:bg-teal-400"
                    >
                      Keep Approved & Regenerate Rest
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRegenerateDay(day.dayNumber, true, true)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold hover:bg-rose-500/30"
                    >
                      Overwrite All
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegenConfirmDay(null)}
                      className="px-2 py-1 rounded-lg text-slate-400 hover:text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Add Activity Inline Form */}
              {addingDay === day.dayNumber && (
                <form
                  onSubmit={(e) => handleAddSubmit(e, day.dayNumber)}
                  className="p-4 bg-slate-950/80 border-b border-slate-800 space-y-3"
                >
                  <div className="text-xs font-semibold text-teal-300">
                    Add Activity to Day {day.dayNumber}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      placeholder="Activity title *"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Location name *"
                      value={newLocation}
                      onChange={(e) => setNewLocation(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder="Est. Cost"
                      value={newCost}
                      onChange={(e) => setNewCost(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="15"
                        step="15"
                        placeholder="Duration (mins)"
                        value={newDuration}
                        onChange={(e) => setNewDuration(e.target.value)}
                        className="w-1/2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                      <select
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                        className="w-1/2 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder="Short description (optional)"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingDay(null)}
                      className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busyKey === `add_${day.dayNumber}`}
                      className="px-3 py-1.5 rounded-lg bg-teal-500 text-slate-950 text-xs font-bold hover:bg-teal-400 disabled:opacity-50"
                    >
                      Save Activity
                    </button>
                  </div>
                </form>
              )}

              {/* Activities Timeline */}
              <div className="p-4 space-y-3">
                {day.activities.length === 0 && (
                  <p className="text-xs text-slate-500 text-center py-4">
                    No activities scheduled for Day {day.dayNumber}. Click Add or Regenerate to populate.
                  </p>
                )}

                {day.activities.map((activity: ItineraryActivityItem, idx: number) => {
                  const isEditing = Boolean(activity.id && editingId === activity.id);

                  return (
                    <div
                      key={activity.id || idx}
                      className={`flex gap-3 p-3 rounded-xl bg-slate-950/60 border transition-colors ${
                        activity.isApproved
                          ? 'border-emerald-500/40 bg-emerald-950/10'
                          : 'border-slate-800/80 hover:border-slate-700/80'
                      }`}
                    >
                      {/* Category Indicator Icon */}
                      <div className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                        {getCategoryIcon(activity.category)}
                      </div>

                      {/* Activity Details or Inline Edit Form */}
                      <div className="flex-1 min-w-0">
                        {isEditing && activity.id ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                              />
                              <input
                                type="text"
                                value={editLocation}
                                onChange={(e) => setEditLocation(e.target.value)}
                                className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                              />
                              <input
                                type="number"
                                min="0"
                                value={editCost}
                                onChange={(e) => setEditCost(e.target.value)}
                                className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                              />
                              <div className="flex gap-2">
                                <input
                                  type="number"
                                  min="15"
                                  step="15"
                                  value={editDuration}
                                  onChange={(e) => setEditDuration(e.target.value)}
                                  className="w-1/2 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                                />
                                <select
                                  value={editCategory}
                                  onChange={(e) => setEditCategory(e.target.value)}
                                  className="w-1/2 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                                >
                                  {CATEGORIES.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                            <input
                              type="text"
                              value={editDesc}
                              onChange={(e) => setEditDesc(e.target.value)}
                              className="w-full px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="px-2.5 py-1 rounded text-xs text-slate-400 hover:text-white"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `edit_${activity.id}`}
                                onClick={() => handleEditSave(activity.id!)}
                                className="flex items-center gap-1 px-2.5 py-1 rounded bg-teal-500 text-slate-950 text-xs font-bold hover:bg-teal-400"
                              >
                                <Check className="w-3 h-3" />
                                <span>Save</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                              <div className="flex items-center gap-2">
                                <h5 className="text-xs font-bold text-slate-200">{activity.title}</h5>
                                {activity.isApproved && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                                    <ShieldCheck className="w-2.5 h-2.5" />
                                    Approved
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${getTimeSlotColor(
                                    activity.timeSlot
                                  )}`}
                                >
                                  {activity.timeSlot}{' '}
                                  {activity.startTime && activity.endTime
                                    ? `(${activity.startTime} - ${activity.endTime})`
                                    : '(Flexible)'}
                                </span>
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                                  {activity.category}
                                </span>
                              </div>
                            </div>

                            <p className="text-xs text-slate-400 leading-relaxed mb-2">
                              {activity.description}
                            </p>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1.5 border-t border-slate-900">
                              <div className="flex items-center gap-1.5 text-slate-400 truncate">
                                <MapPin className="w-3 h-3 text-teal-400 shrink-0" />
                                <span className="truncate">{activity.locationName}</span>
                                {activity.durationMins && (
                                  <span className="text-slate-500">• {activity.durationMins}m</span>
                                )}
                              </div>

                              <div className="flex items-center gap-2">
                                <span className="text-emerald-400 font-semibold shrink-0">
                                  {activity.estimatedCost > 0
                                    ? `${currencySymbol}${activity.estimatedCost.toLocaleString('en-IN')}`
                                    : 'No entry charge'}
                                </span>

                                {isEditable && activity.id && (
                                  <div className="flex items-center gap-1 pl-2 border-l border-slate-800">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleApprove(activity)}
                                      title={activity.isApproved ? 'Unapprove activity' : 'Approve & protect from regeneration'}
                                      className={`p-1 rounded hover:bg-slate-800 transition-colors ${
                                        activity.isApproved ? 'text-emerald-400' : 'text-slate-400 hover:text-emerald-300'
                                      }`}
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => handleReorder(activity.id!, day.dayNumber, idx - 1)}
                                      title="Move up"
                                      className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === day.activities.length - 1}
                                      onClick={() => handleReorder(activity.id!, day.dayNumber, idx + 1)}
                                      title="Move down"
                                      className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    {itinerary.length > 1 && (
                                      <select
                                        value={day.dayNumber}
                                        onChange={(e) =>
                                          handleReorder(activity.id!, Number(e.target.value), 0)
                                        }
                                        title="Move to another day"
                                        className="bg-slate-900 border border-slate-700 rounded text-[10px] text-slate-300 px-1 py-0.5"
                                      >
                                        {itinerary.map((dOption) => (
                                          <option key={dOption.dayNumber} value={dOption.dayNumber}>
                                            D{dOption.dayNumber}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => startEditing(activity)}
                                      title="Edit activity"
                                      className="p-1 rounded text-slate-400 hover:text-teal-300 hover:bg-slate-800"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDelete(activity.id!)}
                                      title="Delete activity"
                                      className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
