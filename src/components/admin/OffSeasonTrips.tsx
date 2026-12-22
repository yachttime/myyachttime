import { useState } from 'react';
import { CalendarOff, Check, X, Clock, Users, Snowflake, Lock, Unlock } from 'lucide-react';
import { Yacht, OffseasonTripRequest, logYachtActivity } from '../../lib/supabase';
import { supabase } from '../../lib/supabase';

interface OffSeasonTripsProps {
  allYachts: Yacht[];
  effectiveYachtId?: string | null;
  effectiveRole?: string;
  currentUserId?: string;
  userName: string;
  onChanged: () => void;
}

interface OffseasonBooking {
  id: string;
  start_date: string;
  end_date: string;
  departure_time: string | null;
  arrival_time: string | null;
  company_id: string | null;
  owner_name: string | null;
  offseason_status: 'open' | 'pending' | 'approved' | null;
  is_offseason: boolean;
  offseason_trip_requests: OffseasonTripRequest[];
}

interface CalendarBooking {
  start_date: string;
  end_date: string;
  notes: string | null;
  owner_name: string | null;
  user_id: string | null;
  is_offseason: boolean | null;
}

interface BookingProfile {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
}

interface SeasonWeek {
  label: string;
  start: string; // YYYY-MM-DD departure date
  end: string;   // YYYY-MM-DD arrival date
  booking: OffseasonBooking | null;
  occupied: boolean; // a regular owner/manager trip overlaps this week
  occupiedOwnerName: string | null;
  occupiedTripDates: string | null;
}

interface YachtRhythm {
  depDow: number;
  depTime: string;
  arrDow: number;
  arrTime: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

const dateStr = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// Normalize any stored time value to HH:MM:SS (some rows carry date+time stamps)
const formatTime = (t: string | null): string => {
  const v = (t || '').trim();
  if (!v) return '';
  if (v.includes('T')) {
    const d = new Date(v);
    if (!isNaN(d.getTime())) {
      return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    }
  }
  const [h = '00', m = '00', s = '00'] = v.split(':');
  return `${h.padStart(2, '0')}:${m.padStart(2, '0')}:${s.padStart(2, '0')}`;
};

const fmtTimestamp = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/Phoenix',
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  });

const fmtDate = (dateStr: string) =>
  new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// The Phoenix-calendar date of a stored timestamp (timestamps are UTC; slicing
// the raw string reads the UTC date, which can differ by a day)
const azDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Phoenix' });

export default function OffSeasonTrips({
  allYachts, effectiveYachtId, effectiveRole, currentUserId, userName, onChanged,
}: OffSeasonTripsProps) {
  const [show, setShow] = useState(false);
  const [yachtId, setYachtId] = useState('');
  const [seasonYear, setSeasonYear] = useState<number>(new Date().getFullYear() + 1);
  const [weeks, setWeeks] = useState<SeasonWeek[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [rhythm, setRhythm] = useState<YachtRhythm>({ depDow: 1, depTime: '11:00:00', arrDow: 0, arrTime: '11:00:00' });

  const canManage = effectiveRole === 'master' || effectiveRole === 'staff' || effectiveRole === 'manager';

  if (!canManage) {
    return (
      <div className="bg-slate-800/50 backdrop-blur-sm rounded-2xl p-6 border border-slate-700 mb-6 flex items-center gap-3">
        <Lock className="w-5 h-5 text-slate-500" />
        <p className="text-slate-400 text-sm">Only managers, staff, and masters can open off-season weeks.</p>
      </div>
    );
  }

  // Learn the yacht's typical weekly rhythm from its own calendar: the most
  // common departure weekday/time and how many days until arrival.
  const loadWeeks = async (id: string, year: number) => {
    setYachtId(id);
    setWeeks([]);
    setMessage('');
    setError('');
    if (!id) return;

    setLoading(true);
    try {
      const { data: bookings, error } = await supabase
        .from('yacht_bookings')
        .select(`
          id, start_date, end_date, departure_time, arrival_time, company_id, owner_name,
          is_offseason, offseason_status,
          offseason_trip_requests (
            id, status, requested_at, requested_by,
            user_profiles!offseason_trip_requests_requested_by_fkey ( first_name, last_name, email )
          )
        `)
        .eq('yacht_id', id)
        .eq('is_offseason', true)
        .gte('start_date', `${year}-01-01`)
        .lte('start_date', `${year}-12-31`)
        .order('start_date', { ascending: true });

      if (error) throw error;

      const { data: allTrips, error: allTripsError } = await supabase
        .from('yacht_bookings')
        .select('start_date, end_date, departure_time, arrival_time, notes, owner_name, user_id, is_offseason')
        .eq('yacht_id', id)
        .order('start_date', { ascending: false });

      if (allTripsError) throw allTripsError;

      const calendarBookings = (allTrips || []) as CalendarBooking[];
      const ownerTrips = calendarBookings.filter(t => t.notes === 'Owner trip');

      // Most common departure weekday + time and arrival offset among this yacht's owner trips
      const rhythms = new Map<string, number>();
      for (const t of ownerTrips) {
        const start = new Date(t.start_date.slice(0, 10) + 'T00:00:00');
        const end = new Date(t.end_date.slice(0, 10) + 'T00:00:00');
        const dep = formatTime(t.departure_time) || '00:00:00';
        const arr = formatTime(t.arrival_time) || dep;
        const key = `${start.getDay()}|${dep}|${end.getDay()}|${arr}`;
        rhythms.set(key, (rhythms.get(key) || 0) + 1);
      }
      let computed = { depDow: 1, depTime: '11:00:00', arrDow: 0, arrTime: '11:00:00' };
      if (rhythms.size > 0) {
        const [best] = [...rhythms.entries()].sort((a, b) => b[1] - a[1]);
        const [depDow, depTime, arrDow, arrTime] = best[0].split('|');
        computed = {
          depDow: Number(depDow),
          depTime,
          arrDow: Number(arrDow),
          arrTime: arrTime === '' ? depTime : arrTime,
        };
      }
      setRhythm(computed);
      const rhythm = computed;

      // Build the season's weeks: first departure-day on/after Apr 1 whose
      // arrival lands on or before Oct 31.
      const built: SeasonWeek[] = [];
      const seasonBookings = (bookings || []) as OffseasonBooking[];
      const regularBookings = calendarBookings.filter(t => t.is_offseason !== true && t.notes !== 'Off-season trip');
      const profileIds = [...new Set(regularBookings.map(t => t.user_id).filter((value): value is string => Boolean(value)))];
      let profiles: BookingProfile[] = [];
      if (profileIds.length > 0) {
        const { data: profileRows, error: profilesError } = await supabase
          .from('user_profiles')
          .select('user_id, first_name, last_name, email')
          .in('user_id', profileIds);
        if (profilesError) throw profilesError;
        profiles = (profileRows || []) as BookingProfile[];
      }
      const profileByUserId = new Map(profiles.map(profile => [profile.user_id, profile]));
      const bookingOwnerName = (booking: CalendarBooking) => {
        const savedName = booking.owner_name?.trim();
        if (savedName) return savedName;
        const profile = booking.user_id ? profileByUserId.get(booking.user_id) : undefined;
        return [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.email || null;
      };

      // Arrival and departure on the same date are a handoff, not an overlap.
      const overlaps = (bStart: string, bEnd: string, wStart: string, wEnd: string) =>
        bStart.slice(0, 10) < wEnd && bEnd.slice(0, 10) > wStart;
      const occupiedTrip = (s: string, e: string) =>
        regularBookings.find(t => overlaps(t.start_date, t.end_date, s, e)) || null;

      const daysUntilArrival = (rhythm.arrDow - rhythm.depDow + 7) % 7 || 7;
      const arrivalFor = (start: Date) => {
        const end = new Date(start);
        end.setDate(end.getDate() + daysUntilArrival);
        return end;
      };

      // April 1 of the season year, then advance to the first matching departure weekday
      const cursor = new Date(year, 3, 1);
      while (cursor.getDay() !== rhythm.depDow) cursor.setDate(cursor.getDate() + 1);
      // If that first week's arrival would land beyond Oct 31, start the following week
      const firstEnd = arrivalFor(cursor);
      if (firstEnd.getFullYear() > year || firstEnd.getMonth() > 9) {
        cursor.setDate(cursor.getDate() + 7);
      }

      let weekStart = new Date(cursor);
      while (true) {
        const weekEnd = arrivalFor(weekStart);
        if (weekEnd.getFullYear() > year || (weekEnd.getFullYear() === year && weekEnd.getMonth() > 9)) break;

        const s = dateStr(weekStart);
        const e = dateStr(weekEnd);
        const match = seasonBookings.find(b => overlaps(b.start_date, b.end_date, s, e)) || null;
        const occupied = occupiedTrip(s, e);
        built.push({
          label: `${fmtDate(s)} → ${fmtDate(e)}`,
          start: s,
          end: e,
          booking: match,
          occupied: !!occupied,
          occupiedOwnerName: occupied ? bookingOwnerName(occupied) : null,
          occupiedTripDates: occupied ? `${fmtDate(azDate(occupied.start_date))} → ${fmtDate(azDate(occupied.end_date))}` : null,
        });

        weekStart.setDate(weekStart.getDate() + 7);
      }

      setWeeks(built);
    } catch (err: any) {
      setError(err.message || 'Failed to load off-season weeks');
    } finally {
      setLoading(false);
    }
  };

  const openWeek = async (week: SeasonWeek) => {
    if (!yachtId || busy) return;
    setBusy(true);
    setError('');
    try {
      const yacht = allYachts.find(y => y.id === yachtId);
      if (!yacht) throw new Error('Yacht not found');

      const dep = week.booking?.departure_time || rhythm.depTime;
      const arr = week.booking?.arrival_time || rhythm.arrTime;

      const { error: insertError } = await supabase.from('yacht_bookings').insert({
        yacht_id: yachtId,
        user_id: currentUserId,
        start_date: `${week.start}T${dep}`,
        end_date: `${week.end}T${arr}`,
        departure_time: dep,
        arrival_time: arr,
        notes: 'Off-season trip',
        is_offseason: true,
        offseason_status: 'open',
        checked_in: false,
        checked_out: false,
        company_id: yacht.company_id,
      }).select().single();

      if (insertError) throw insertError;

      await logYachtActivity(
        yachtId,
        yacht.name,
        `Off-season week opened: ${week.start} to ${week.end}`,
        currentUserId,
        userName
      );

      setMessage(`Week of ${week.start} is now open for requests.`);
      await loadWeeks(yachtId, seasonYear);
      onChanged();
    } catch (err: any) {
      setError(err.message || 'Failed to open week');
    } finally {
      setBusy(false);
    }
  };

  const closeWeek = async (week: SeasonWeek) => {
    if (!week.booking || busy) return;
    setBusy(true);
    setError('');
    try {
      const { error: delError } = await supabase
        .from('yacht_bookings')
        .delete()
        .eq('id', week.booking.id)
        .eq('offseason_status', 'open'); // only open weeks can be closed

      if (delError) throw delError;

      const yacht = allYachts.find(y => y.id === yachtId);
      if (yacht) {
        await logYachtActivity(yachtId, yacht.name, `Off-season week closed: ${week.start} to ${week.end}`, currentUserId, userName);
      }

      setMessage(`Week of ${week.start} is no longer open.`);
      await loadWeeks(yachtId, seasonYear);
      onChanged();
    } catch (err: any) {
      setError(err.message || 'Failed to close week');
    } finally {
      setBusy(false);
    }
  };

  const decideRequest = async (request: OffseasonTripRequest, decision: 'approved' | 'denied') => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (decision === 'approved') {
        const { error: approveErr } = await supabase.rpc('approve_offseason_request', {
          p_request_id: request.id,
        });
        if (approveErr) throw approveErr;
      }

      if (decision === 'denied') {
        const { error: denyErr } = await supabase.rpc('deny_offseason_request', {
          p_request_id: request.id,
        });
        if (denyErr) throw denyErr;
      }

      const yacht = allYachts.find(y => y.id === yachtId);
      if (yacht) {
        await logYachtActivity(
          yachtId,
          yacht.name,
          decision === 'approved'
            ? `Off-season request approved for week of ${request.requested_at.slice(0, 10)}`
            : `Off-season request denied for week of ${request.requested_at.slice(0, 10)}`,
          currentUserId,
          userName
        );
      }

      setMessage(decision === 'approved' ? 'Request approved — the week now belongs to that owner.' : 'Request denied.');
      await loadWeeks(yachtId, seasonYear);
      onChanged();
    } catch (err: any) {
      setError(err.message || 'Failed to update request');
    } finally {
      setBusy(false);
    }
  };

  const years = [new Date().getFullYear(), new Date().getFullYear() + 1, new Date().getFullYear() + 2];

  return (
    <div className="mb-6">
      {!show ? (
        <button
          onClick={() => setShow(true)}
          className="flex items-center gap-2 bg-indigo-500 hover:bg-indigo-600 text-white px-6 py-3 rounded-lg font-semibold transition-all duration-300 shadow-lg"
        >
          <Snowflake className="w-5 h-5" />
          Off-Season Trips
        </button>
      ) : (
        <div className="bg-slate-800/50 backdrop-blur-sm rounded-2xl p-6 border border-slate-700">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xl font-semibold flex items-center gap-2">
              <CalendarOff className="w-5 h-5 text-indigo-400" />
              Off-Season Trips (April – October)
            </h3>
            <button onClick={() => { setShow(false); setWeeks([]); setMessage(''); setError(''); }} className="text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-sm font-medium mb-2">Yacht *</label>
              <select
                value={yachtId}
                onChange={(e) => loadWeeks(e.target.value, seasonYear)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">Select a yacht</option>
                {allYachts
                  .filter(y => {
                    if (y.is_active === false) return false;
                    if (effectiveRole === 'manager' && effectiveYachtId && y.id !== effectiveYachtId) return false;
                    return true;
                  })
                  .map(y => <option key={y.id} value={y.id}>{y.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Season Year *</label>
              <select
                value={seasonYear}
                onChange={(e) => loadWeeks(yachtId, Number(e.target.value))}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-indigo-500"
              >
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </div>

          {loading && <p className="text-slate-400 text-sm mb-4">Loading weeks...</p>}

          {error && (
            <div className="bg-red-500/10 border border-red-500 text-red-500 px-4 py-3 rounded-lg text-sm mb-4">{error}</div>
          )}
          {message && (
            <div className="bg-green-500/10 border border-green-500 text-green-500 px-4 py-3 rounded-lg text-sm mb-4">{message}</div>
          )}

          {weeks.length > 0 && (
            <div className="space-y-2">
              {weeks.map(week => {
                const b = week.booking;
                const pending = (b?.offseason_trip_requests || []).filter(r => r.status === 'pending');
                const approvedRequest = (b?.offseason_trip_requests || []).find(r => r.status === 'approved');
                const ownerName = b?.owner_name?.trim()
                  || [approvedRequest?.user_profiles?.first_name, approvedRequest?.user_profiles?.last_name].filter(Boolean).join(' ')
                  || approvedRequest?.user_profiles?.email
                  || null;
                return (
                  <div key={week.start} className="bg-slate-900/50 border border-slate-700 rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Unlock className={`w-4 h-4 ${b ? 'text-indigo-400' : 'text-slate-600'}`} />
                        <span className="text-white font-medium">{week.label}</span>
                        {b?.offseason_status === 'open' && (
                          <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Open for requests</span>
                        )}
                        {b?.offseason_status === 'pending' && (
                          <span className="text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">{pending.length} pending request{pending.length === 1 ? '' : 's'}</span>
                        )}
                        {b?.offseason_status === 'approved' && (
                          <span className="text-xs px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30">
                            Approved{ownerName ? ` — ${ownerName}` : ''}
                          </span>
                        )}
                        {week.occupied && (
                          <span className="text-xs px-2 py-0.5 rounded bg-slate-600/40 text-slate-300 border border-slate-500/30">
                            Booked{week.occupiedOwnerName ? ` — ${week.occupiedOwnerName}` : ''}
                            {week.occupiedTripDates ? ` · ${week.occupiedTripDates}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {!b && !week.occupied && (
                          <button
                            onClick={() => openWeek(week)}
                            disabled={busy}
                            className="bg-indigo-500 hover:bg-indigo-600 text-white text-sm px-4 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                          >
                            Open Week
                          </button>
                        )}
                        {b?.offseason_status === 'open' && (
                          <button
                            onClick={() => closeWeek(week)}
                            disabled={busy}
                            className="bg-slate-700 hover:bg-slate-600 text-slate-200 text-sm px-4 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                          >
                            Close Week
                          </button>
                        )}
                      </div>
                    </div>

                    {pending.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-slate-700 space-y-2">
                        {pending.map(r => (
                          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <div className="flex items-center gap-2 text-slate-300">
                              <Users className="w-4 h-4 text-slate-500" />
                              <span className="font-medium text-white">
                                {[r.user_profiles?.first_name, r.user_profiles?.last_name].filter(Boolean).join(' ') || r.user_profiles?.email || 'Requester'}
                              </span>
                              <span className="flex items-center gap-1 text-slate-400">
                                <Clock className="w-3.5 h-3.5" /> {fmtTimestamp(r.requested_at)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => decideRequest(r, 'approved')}
                                disabled={busy}
                                className="flex items-center gap-1 bg-teal-600 hover:bg-teal-500 text-white text-xs px-3 py-1 rounded transition-colors disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                onClick={() => decideRequest(r, 'denied')}
                                disabled={busy}
                                className="flex items-center gap-1 bg-red-600/80 hover:bg-red-600 text-white text-xs px-3 py-1 rounded transition-colors disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" /> Deny
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {yachtId && !loading && weeks.length === 0 && (
            <p className="text-slate-400 text-sm">No off-season weeks available for this yacht and season.</p>
          )}
        </div>
      )}
    </div>
  );
}
