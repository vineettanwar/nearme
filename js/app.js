/* ============================================================
   NearMe — Main Application Entry Point (Supabase Backend)
   ============================================================ */

import { CATEGORIES, getCategoryById, avatarColor, avatarInitial } from './data.js';
import { showToast } from './toast.js';
import {
  initMap, setMarkers, addSingleMarker, setUserLocation,
  flyTo, panTo, getCenter, getMap, onMapClick, offMapClick,
  distanceKm, formatDistance,
  setRangeCircle, removeRangeCircle,
} from './map.js';
import {
  supabase, signUp, signIn, signOut as authSignOut,
  getCurrentUser, getSession, onAuthChange, getProfile,
} from './supabase.js';
import {
  fetchActivities, fetchActivity, createActivity,
  joinActivity, leaveActivity,
  addComment as storeAddComment, fetchComments,
  subscribeToChanges,
} from './store.js';

/* ============================================================
   State
   ============================================================ */
let activities = [];
let userPos = null;
let currentUser = null;       // { id, username, email, avatarColor }
let selectedCategory = null;
let selectedFilter = null;
let selectedTime = 'all';
let rangeKm = 25;
const RANGE_MAX = 25;
let pinMode = false;
let createLocation = null;
let createLocationName = null;
let currentDetailId = null;
let realtimeUnsub = null;

// Address autocomplete
let addressDebounceTimer = null;
let abortController = null;

/* ============================================================
   DOM refs
   ============================================================ */
const $ = sel => document.querySelector(sel);
const $$ = sel => document.querySelectorAll(sel);

const dom = {
  searchInput:     $('#search-input'),
  searchClear:     $('#search-clear'),
  filterChips:     $('#filter-chips'),
  timeFilter:      $('#time-filter'),
  countNumber:     $('#count-number'),
  overlay:         $('#overlay'),
  createPanel:     $('#create-panel'),
  detailPanel:     $('#detail-panel'),
  pinBanner:       $('#pin-mode-banner'),
  btnLocate:       $('#btn-locate'),
  btnCreate:       $('#btn-create'),
  btnUser:         $('#btn-user'),
  userInitial:     $('#user-initial'),
  // Range
  rangeSlider:     $('#range-slider'),
  rangeValue:      $('#range-value'),
  rangeTrackFill:  $('#range-track-fill'),
  rangeReset:      $('#range-reset'),
  // Create form
  categorySelect:  $('#category-select'),
  createForm:      $('#create-form'),
  activityTitle:   $('#activity-title'),
  activityDesc:    $('#activity-desc'),
  activityDate:    $('#activity-date'),
  activityTime:    $('#activity-time'),
  activityMax:     $('#activity-max'),
  btnUseLocation:  $('#btn-use-location'),
  btnPickMap:      $('#btn-pick-map'),
  locationPreview: $('#location-preview'),
  btnSubmit:       $('#btn-submit-activity'),
  // Address
  addressInput:    $('#address-input'),
  addressClear:    $('#address-clear'),
  addressSuggestions: $('#address-suggestions'),
  // Detail panel
  detailHero:      $('#detail-hero'),
  detailCategory:  $('#detail-category'),
  detailTitle:     $('#detail-title'),
  detailHostedBy:  $('#detail-hosted-by'),
  detailDatetime:  $('#detail-datetime'),
  detailLocationInfo: $('#detail-location-info'),
  detailDistance:   $('#detail-distance'),
  detailParticipantsInfo: $('#detail-participants-info'),
  detailDescription: $('#detail-description'),
  detailParticipantCount: $('#detail-participant-count'),
  detailParticipants: $('#detail-participants'),
  btnJoin:         $('#btn-join'),
  detailComments:  $('#detail-comments'),
  commentInput:    $('#comment-input'),
  btnSendComment:  $('#btn-send-comment'),
  // Auth
  authModal:       $('#auth-modal'),
  authSignup:      $('#auth-signup'),
  authSignin:      $('#auth-signin'),
  signupUsername:   $('#signup-username'),
  signupEmail:     $('#signup-email'),
  signupPassword:  $('#signup-password'),
  btnSignup:       $('#btn-signup'),
  signinEmail:     $('#signin-email'),
  signinPassword:  $('#signin-password'),
  btnSignin:       $('#btn-signin'),
  btnShowSignin:   $('#btn-show-signin'),
  btnShowSignup:   $('#btn-show-signup'),
  authError:       $('#auth-error'),
  // User menu
  userMenu:        $('#user-menu'),
  menuAvatar:      $('#menu-avatar'),
  menuUsername:     $('#menu-username'),
  menuEmail:       $('#menu-email'),
  btnSignout:      $('#btn-signout'),
  // Pin mode
  btnCancelPin:    $('#btn-cancel-pin'),
};

/* ============================================================
   Init
   ============================================================ */
(async function boot() {
  // Get user location
  const defaultCenter = [12.9716, 77.5946];
  let center = defaultCenter;

  try {
    const pos = await getUserPosition();
    center = [pos.coords.latitude, pos.coords.longitude];
    userPos = center;
  } catch {
    showToast('Using default location (Bangalore)', 'info');
    userPos = defaultCenter;
  }

  // Init map
  initMap(center, 14);
  if (userPos) setUserLocation(userPos);

  // Render static UI
  renderFilterChips();
  renderCategoryGrid();
  updateRangeUI();

  // Bind events
  bindEvents();

  // Check auth
  const session = await getSession();
  if (session?.user) {
    await onSignedIn(session.user);
  } else {
    openModal(dom.authModal);
  }

  // Listen for auth changes
  onAuthChange(async (event, session) => {
    if (event === 'SIGNED_IN' && session?.user) {
      await onSignedIn(session.user);
    } else if (event === 'SIGNED_OUT') {
      onSignedOut();
    }
  });
})();

/* ============================================================
   Auth handlers
   ============================================================ */
async function onSignedIn(user) {
  try {
    const profile = await getProfile(user.id);
    currentUser = {
      id: user.id,
      email: user.email,
      username: profile.username,
      avatarColor: profile.avatar_color || '#6C5CE7',
    };
  } catch {
    // Profile might not exist yet (trigger creating it)
    currentUser = {
      id: user.id,
      email: user.email,
      username: user.user_metadata?.username || 'User',
      avatarColor: user.user_metadata?.avatar_color || '#6C5CE7',
    };
  }

  // Update UI
  dom.userInitial.textContent = avatarInitial(currentUser.username);
  dom.btnUser.style.background = currentUser.avatarColor;
  closeModal(dom.authModal);

  // Load activities
  await loadActivities();

  // Subscribe to realtime
  if (realtimeUnsub) realtimeUnsub();
  realtimeUnsub = subscribeToChanges(async (table) => {
    await loadActivities();
    // If detail panel is open, refresh it
    if (currentDetailId && !dom.detailPanel.classList.contains('hidden')) {
      await openDetail(currentDetailId);
    }
  });

  showToast(`Welcome, ${currentUser.username}! 🎉`, 'success');
}

function onSignedOut() {
  currentUser = null;
  activities = [];
  if (realtimeUnsub) { realtimeUnsub(); realtimeUnsub = null; }
  updateMarkers();
  dom.userInitial.textContent = '?';
  dom.btnUser.style.background = '';
  openModal(dom.authModal);
}

/* ============================================================
   Data loading
   ============================================================ */
async function loadActivities() {
  try {
    activities = await fetchActivities();
    updateMarkers();
  } catch (err) {
    console.error('Failed to load activities:', err);
    showToast('Failed to load activities', 'error');
  }
}

/* ============================================================
   Geolocation
   ============================================================ */
function getUserPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('No geolocation'));
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 60000,
    });
  });
}

/* ============================================================
   Filters
   ============================================================ */
function renderFilterChips() {
  dom.filterChips.innerHTML = `
    <button class="filter-chip active" data-cat="all">
      <span>🌐</span> All
    </button>
    ${CATEGORIES.map(c => `
      <button class="filter-chip" data-cat="${c.id}">
        <span>${c.emoji}</span> ${c.label}
      </button>
    `).join('')}
  `;
}

function getFilteredActivities() {
  let list = [...activities];

  if (selectedFilter && selectedFilter !== 'all') {
    list = list.filter(a => a.category === selectedFilter);
  }

  const now = new Date();
  const today = now.toISOString().split('T')[0];
  if (selectedTime === 'today') {
    list = list.filter(a => a.date === today);
  } else if (selectedTime === 'week') {
    const weekEnd = new Date(now);
    weekEnd.setDate(weekEnd.getDate() + 7);
    list = list.filter(a => {
      const d = new Date(a.date);
      return d >= now && d <= weekEnd;
    });
  }

  if (userPos && rangeKm < RANGE_MAX) {
    list = list.filter(a => distanceKm(userPos, [a.lat, a.lng]) <= rangeKm);
  }

  const q = dom.searchInput.value.trim().toLowerCase();
  if (q) {
    list = list.filter(a =>
      a.title.toLowerCase().includes(q) ||
      a.description.toLowerCase().includes(q) ||
      a.category.toLowerCase().includes(q) ||
      a.host.toLowerCase().includes(q)
    );
  }

  return list;
}

function updateMarkers() {
  const filtered = getFilteredActivities();
  setMarkers(filtered, id => openDetail(id));
  dom.countNumber.textContent = filtered.length;
  dom.countNumber.classList.add('count-animate');
  setTimeout(() => dom.countNumber.classList.remove('count-animate'), 300);
}

/* ============================================================
   Range slider
   ============================================================ */
function updateRangeUI() {
  const pct = ((rangeKm - 0.5) / (RANGE_MAX - 0.5)) * 100;
  dom.rangeTrackFill.style.width = `${pct}%`;
  if (rangeKm >= RANGE_MAX) {
    dom.rangeValue.textContent = 'All';
    removeRangeCircle();
  } else if (rangeKm < 1) {
    dom.rangeValue.textContent = `${Math.round(rangeKm * 1000)}m`;
    if (userPos) setRangeCircle(userPos, rangeKm);
  } else {
    dom.rangeValue.textContent = `${rangeKm} km`;
    if (userPos) setRangeCircle(userPos, rangeKm);
  }
}

/* ============================================================
   Category grid (create form)
   ============================================================ */
function renderCategoryGrid() {
  dom.categorySelect.innerHTML = CATEGORIES.map(c => `
    <div class="category-option" data-cat="${c.id}">
      <span class="cat-emoji">${c.emoji}</span>
      <span class="cat-label">${c.label}</span>
    </div>
  `).join('');
}

/* ============================================================
   Panel helpers
   ============================================================ */
function openPanel(panel) {
  panel.classList.remove('hidden');
  dom.overlay.classList.remove('hidden');
  requestAnimationFrame(() => panel.classList.add('open'));
}

function closePanel(panel) {
  panel.classList.remove('open');
  dom.overlay.classList.add('hidden');
  setTimeout(() => panel.classList.add('hidden'), 400);
}

function openModal(modal) { modal.classList.remove('hidden'); }
function closeModal(modal) { modal.classList.add('hidden'); }

/* ============================================================
   Create Panel
   ============================================================ */
function openCreatePanel() {
  if (!currentUser) { openModal(dom.authModal); return; }
  resetCreateForm();
  openPanel(dom.createPanel);
}

function resetCreateForm() {
  dom.createForm.reset();
  selectedCategory = null;
  createLocation = null;
  createLocationName = null;
  dom.locationPreview.classList.add('hidden');
  dom.btnSubmit.disabled = true;
  dom.categorySelect.querySelectorAll('.category-option').forEach(el => el.classList.remove('selected'));
  dom.btnUseLocation.classList.remove('active');
  dom.btnPickMap.classList.remove('active');
  dom.addressInput.value = '';
  dom.addressClear.classList.add('hidden');
  dom.addressSuggestions.classList.add('hidden');
  dom.addressSuggestions.innerHTML = '';
  dom.activityDate.value = new Date().toISOString().split('T')[0];
  dom.activityDate.min = new Date().toISOString().split('T')[0];
}

function validateCreateForm() {
  const valid = selectedCategory &&
    dom.activityTitle.value.trim() &&
    dom.activityDate.value &&
    dom.activityTime.value &&
    createLocation;
  dom.btnSubmit.disabled = !valid;
}

async function submitActivity(e) {
  e.preventDefault();
  if (dom.btnSubmit.disabled || !currentUser) return;

  dom.btnSubmit.disabled = true;
  dom.btnSubmit.textContent = 'Creating...';

  try {
    const newActivity = await createActivity({
      category: selectedCategory,
      title: dom.activityTitle.value.trim(),
      description: dom.activityDesc.value.trim(),
      date: dom.activityDate.value,
      time: dom.activityTime.value,
      maxParticipants: dom.activityMax.value ? parseInt(dom.activityMax.value) : null,
      lat: createLocation[0],
      lng: createLocation[1],
      locationName: createLocationName || null,
      hostId: currentUser.id,
    });

    closePanel(dom.createPanel);
    showToast('Activity created! 🎉', 'success');
    flyTo([newActivity.lat, newActivity.lng], 15);
    await loadActivities();
  } catch (err) {
    console.error('Failed to create activity:', err);
    showToast('Failed to create activity: ' + err.message, 'error');
    dom.btnSubmit.disabled = false;
    dom.btnSubmit.textContent = 'Create Activity';
  }
}

/* ============================================================
   Detail Panel
   ============================================================ */
async function openDetail(id) {
  let activity;
  try {
    activity = await fetchActivity(id);
  } catch (err) {
    console.error('Failed to load activity:', err);
    showToast('Could not load activity', 'error');
    return;
  }
  if (!activity) return;

  currentDetailId = id;
  const cat = getCategoryById(activity.category);

  dom.detailHero.style.background = `linear-gradient(135deg, ${cat.color}33 0%, ${cat.color}11 100%)`;
  dom.detailCategory.innerHTML = `<span>${cat.emoji}</span> ${cat.label}`;
  dom.detailTitle.textContent = activity.title;
  dom.detailHostedBy.textContent = `Hosted by ${activity.host}`;

  const actDate = new Date(activity.date + 'T' + activity.time);
  dom.detailDatetime.innerHTML = `
    <span class="info-label">📅 When</span>
    <span class="info-value">${formatDate(actDate)}</span>
  `;

  const locDisplay = activity.locationName || `${activity.lat.toFixed(4)}, ${activity.lng.toFixed(4)}`;
  dom.detailLocationInfo.innerHTML = `
    <span class="info-label">📍 Location</span>
    <span class="info-value">${escapeHtml(locDisplay)}</span>
  `;

  if (userPos) {
    const dist = distanceKm(userPos, [activity.lat, activity.lng]);
    dom.detailDistance.innerHTML = `
      <span class="info-label">🚶 Distance</span>
      <span class="info-value">${formatDistance(dist)}</span>
    `;
  } else {
    dom.detailDistance.innerHTML = `
      <span class="info-label">🚶 Distance</span>
      <span class="info-value">—</span>
    `;
  }

  const pCount = activity.participants.length;
  const maxP = activity.maxParticipants;
  dom.detailParticipantsInfo.innerHTML = `
    <span class="info-label">👥 Spots</span>
    <span class="info-value">${pCount}${maxP ? ' / ' + maxP : ''}</span>
  `;

  dom.detailDescription.textContent = activity.description || 'No description provided.';
  dom.detailParticipantCount.textContent = pCount;
  renderParticipants(activity);
  updateJoinButton(activity);
  renderComments(activity);

  openPanel(dom.detailPanel);
  panTo([activity.lat, activity.lng]);
}

function renderParticipants(activity) {
  dom.detailParticipants.innerHTML = activity.participants.map(p => {
    const bg = p.avatarColor || avatarColor(p.username);
    return `
      <div class="participant-avatar" style="background: ${bg}">
        ${avatarInitial(p.username)}
        <span class="tooltip">${p.username}</span>
      </div>
    `;
  }).join('');
}

function updateJoinButton(activity) {
  if (!currentUser) {
    dom.btnJoin.textContent = 'Sign in to join';
    dom.btnJoin.className = 'join-btn';
    dom.btnJoin.disabled = false;
    return;
  }

  const joined = activity.participants.some(p => p.userId === currentUser.id);
  const full = activity.maxParticipants && activity.participants.length >= activity.maxParticipants;
  const isHost = activity.hostId === currentUser.id;

  if (isHost) {
    dom.btnJoin.textContent = 'You\'re the host';
    dom.btnJoin.className = 'join-btn joined';
    dom.btnJoin.disabled = true;
  } else if (joined) {
    dom.btnJoin.textContent = 'Leave Activity';
    dom.btnJoin.className = 'join-btn joined';
    dom.btnJoin.disabled = false;
  } else if (full) {
    dom.btnJoin.textContent = 'Activity Full';
    dom.btnJoin.className = 'join-btn joined';
    dom.btnJoin.disabled = true;
  } else {
    dom.btnJoin.textContent = 'Join Activity';
    dom.btnJoin.className = 'join-btn';
    dom.btnJoin.disabled = false;
  }
}

async function toggleJoin() {
  if (!currentUser) { openModal(dom.authModal); return; }

  const activity = activities.find(a => a.id === currentDetailId);
  if (!activity) return;
  if (activity.hostId === currentUser.id) return;

  const joined = activity.participants.some(p => p.userId === currentUser.id);

  try {
    if (joined) {
      await leaveActivity(currentDetailId, currentUser.id);
      showToast('Left the activity', 'info');
    } else {
      if (activity.maxParticipants && activity.participants.length >= activity.maxParticipants) {
        showToast('Activity is full!', 'error');
        return;
      }
      await joinActivity(currentDetailId, currentUser.id);
      showToast('Joined! See you there 🙌', 'success');
    }
    // Refresh
    await loadActivities();
    await openDetail(currentDetailId);
  } catch (err) {
    console.error('Join/leave failed:', err);
    showToast('Action failed: ' + err.message, 'error');
  }
}

/* ============================================================
   Comments
   ============================================================ */
function renderComments(activity) {
  const comments = activity.comments || [];
  if (!comments.length) {
    dom.detailComments.innerHTML = `
      <p style="color: var(--clr-text-muted); font-size: var(--fs-sm); text-align: center; padding: var(--sp-4);">
        No comments yet. Be the first!
      </p>
    `;
    return;
  }

  dom.detailComments.innerHTML = comments.map(c => {
    const bg = c.authorColor || avatarColor(c.author);
    return `
      <div class="comment">
        <div class="comment-avatar" style="background: ${bg}">${avatarInitial(c.author)}</div>
        <div class="comment-body">
          <div class="comment-author">${escapeHtml(c.author)}</div>
          <div class="comment-text">${escapeHtml(c.text)}</div>
          <div class="comment-time">${timeAgo(c.time)}</div>
        </div>
      </div>
    `;
  }).join('');

  dom.detailComments.scrollTop = dom.detailComments.scrollHeight;
}

async function handleAddComment() {
  if (!currentUser) { openModal(dom.authModal); return; }

  const text = dom.commentInput.value.trim();
  if (!text || !currentDetailId) return;

  try {
    await storeAddComment(currentDetailId, currentUser.id, text);
    dom.commentInput.value = '';
    await openDetail(currentDetailId);
  } catch (err) {
    console.error('Comment failed:', err);
    showToast('Failed to post comment', 'error');
  }
}

/* ============================================================
   Address Autocomplete (Nominatim)
   ============================================================ */
async function searchAddress(query) {
  if (query.length < 3) { dom.addressSuggestions.classList.add('hidden'); return; }

  dom.addressSuggestions.innerHTML = `<div class="suggestion-loading">Searching<span class="dots"></span></div>`;
  dom.addressSuggestions.classList.remove('hidden');

  if (abortController) abortController.abort();
  abortController = new AbortController();

  try {
    const params = new URLSearchParams({
      q: query, format: 'json', addressdetails: '1', limit: '6', 'accept-language': 'en',
    });
    if (userPos) {
      params.set('viewbox', `${userPos[1]-0.5},${userPos[0]+0.5},${userPos[1]+0.5},${userPos[0]-0.5}`);
      params.set('bounded', '0');
    }

    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
      signal: abortController.signal,
      headers: { 'User-Agent': 'NearMe-App/1.0' },
    });
    if (!res.ok) throw new Error('Nominatim error');
    const results = await res.json();

    if (!results.length) {
      dom.addressSuggestions.innerHTML = `<div class="suggestion-loading">No results found</div>`;
      return;
    }

    dom.addressSuggestions.innerHTML = results.map(r => {
      const icon = getPlaceIcon(r.type, r.class);
      const name = r.name || r.display_name.split(',')[0];
      return `
        <div class="suggestion-item" data-lat="${r.lat}" data-lng="${r.lon}" data-name="${escapeAttr(name)}" data-display="${escapeAttr(r.display_name)}">
          <span class="suggestion-icon">${icon}</span>
          <div class="suggestion-text">
            <div class="suggestion-name">${escapeHtml(name)}</div>
            <div class="suggestion-address">${escapeHtml(r.display_name)}</div>
          </div>
        </div>`;
    }).join('');
  } catch (err) {
    if (err.name !== 'AbortError') {
      dom.addressSuggestions.innerHTML = `<div class="suggestion-loading">Search failed</div>`;
    }
  }
}

function selectSuggestion(item) {
  createLocation = [parseFloat(item.dataset.lat), parseFloat(item.dataset.lng)];
  createLocationName = item.dataset.name;
  dom.addressInput.value = item.dataset.name;
  dom.addressClear.classList.remove('hidden');
  dom.addressSuggestions.classList.add('hidden');
  dom.btnUseLocation.classList.remove('active');
  dom.btnPickMap.classList.remove('active');
  dom.locationPreview.innerHTML = `📍 <strong>${escapeHtml(item.dataset.name)}</strong><br><span style="opacity:0.7">${escapeHtml(item.dataset.display)}</span>`;
  dom.locationPreview.classList.remove('hidden');
  validateCreateForm();
}

function getPlaceIcon(type, cls) {
  if (cls === 'amenity') return '🏪';
  if (cls === 'building') return '🏢';
  if (cls === 'leisure') return '🎯';
  if (cls === 'tourism') return '🗺️';
  if (type === 'city' || type === 'town') return '🏙️';
  return '📍';
}

/* ============================================================
   Pin mode
   ============================================================ */
function enterPinMode() {
  pinMode = true;
  closePanel(dom.createPanel);
  dom.pinBanner.classList.remove('hidden');
  getMap().getContainer().style.cursor = 'crosshair';

  onMapClick(latlng => {
    if (!pinMode) return;
    createLocation = latlng;
    createLocationName = null;
    exitPinMode();
    dom.btnPickMap.classList.add('active');
    dom.btnUseLocation.classList.remove('active');
    dom.addressInput.value = '';
    dom.addressClear.classList.add('hidden');
    dom.locationPreview.textContent = `📍 ${latlng[0].toFixed(5)}, ${latlng[1].toFixed(5)}`;
    dom.locationPreview.classList.remove('hidden');
    reverseGeocode(latlng);
    validateCreateForm();
    openPanel(dom.createPanel);
  });
}

function exitPinMode() {
  pinMode = false;
  dom.pinBanner.classList.add('hidden');
  getMap().getContainer().style.cursor = '';
  offMapClick();
}

async function reverseGeocode(latlng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${latlng[0]}&lon=${latlng[1]}&format=json&addressdetails=1`,
      { headers: { 'User-Agent': 'NearMe-App/1.0' } }
    );
    if (!res.ok) return;
    const data = await res.json();
    if (data?.display_name) {
      const name = data.name || data.display_name.split(',')[0];
      createLocationName = name;
      dom.locationPreview.innerHTML = `📍 <strong>${escapeHtml(name)}</strong><br><span style="opacity:0.7">${escapeHtml(data.display_name)}</span>`;
    }
  } catch { /* silent */ }
}

/* ============================================================
   Event binding
   ============================================================ */
function bindEvents() {
  // --- Search ---
  dom.searchInput.addEventListener('input', () => {
    dom.searchClear.classList.toggle('hidden', !dom.searchInput.value);
    updateMarkers();
  });
  dom.searchClear.addEventListener('click', () => {
    dom.searchInput.value = '';
    dom.searchClear.classList.add('hidden');
    updateMarkers();
  });

  // --- Category filter ---
  dom.filterChips.addEventListener('click', e => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    dom.filterChips.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    selectedFilter = chip.dataset.cat === 'all' ? null : chip.dataset.cat;
    updateMarkers();
  });

  // --- Time filter ---
  dom.timeFilter.addEventListener('click', e => {
    const chip = e.target.closest('.time-chip');
    if (!chip) return;
    dom.timeFilter.querySelectorAll('.time-chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    selectedTime = chip.dataset.time;
    updateMarkers();
  });

  // --- Range ---
  dom.rangeSlider.addEventListener('input', () => {
    rangeKm = parseFloat(dom.rangeSlider.value);
    updateRangeUI();
    updateMarkers();
  });
  dom.rangeReset.addEventListener('click', () => {
    rangeKm = RANGE_MAX;
    dom.rangeSlider.value = RANGE_MAX;
    updateRangeUI();
    updateMarkers();
  });

  // --- Locate ---
  dom.btnLocate.addEventListener('click', async () => {
    try {
      const pos = await getUserPosition();
      userPos = [pos.coords.latitude, pos.coords.longitude];
      setUserLocation(userPos);
      flyTo(userPos);
      if (rangeKm < RANGE_MAX) setRangeCircle(userPos, rangeKm);
      updateMarkers();
      showToast('Centered on your location', 'success');
    } catch { showToast('Could not get your location', 'error'); }
  });

  // --- Create ---
  dom.btnCreate.addEventListener('click', openCreatePanel);

  // --- Category select ---
  dom.categorySelect.addEventListener('click', e => {
    const opt = e.target.closest('.category-option');
    if (!opt) return;
    dom.categorySelect.querySelectorAll('.category-option').forEach(el => el.classList.remove('selected'));
    opt.classList.add('selected');
    selectedCategory = opt.dataset.cat;
    validateCreateForm();
  });

  // --- Form validation ---
  [dom.activityTitle, dom.activityDate, dom.activityTime].forEach(el => {
    el.addEventListener('input', validateCreateForm);
  });

  // --- Location buttons ---
  dom.btnUseLocation.addEventListener('click', () => {
    if (!userPos) { showToast('Location not available', 'error'); return; }
    createLocation = [...userPos];
    createLocationName = null;
    dom.btnUseLocation.classList.add('active');
    dom.btnPickMap.classList.remove('active');
    dom.addressInput.value = '';
    dom.addressClear.classList.add('hidden');
    dom.locationPreview.textContent = `📍 ${userPos[0].toFixed(5)}, ${userPos[1].toFixed(5)}`;
    dom.locationPreview.classList.remove('hidden');
    reverseGeocode(userPos);
    validateCreateForm();
  });
  dom.btnPickMap.addEventListener('click', enterPinMode);

  // --- Address autocomplete ---
  dom.addressInput.addEventListener('input', () => {
    const q = dom.addressInput.value.trim();
    dom.addressClear.classList.toggle('hidden', !q);
    clearTimeout(addressDebounceTimer);
    if (q.length < 3) { dom.addressSuggestions.classList.add('hidden'); return; }
    addressDebounceTimer = setTimeout(() => searchAddress(q), 350);
  });
  dom.addressClear.addEventListener('click', () => {
    dom.addressInput.value = '';
    dom.addressClear.classList.add('hidden');
    dom.addressSuggestions.classList.add('hidden');
  });
  dom.addressSuggestions.addEventListener('click', e => {
    const item = e.target.closest('.suggestion-item');
    if (item) selectSuggestion(item);
  });
  dom.addressInput.addEventListener('keydown', e => {
    if (e.key === 'Escape') dom.addressSuggestions.classList.add('hidden');
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.address-search-group')) dom.addressSuggestions.classList.add('hidden');
  });

  // --- Pin ---
  dom.btnCancelPin.addEventListener('click', () => { exitPinMode(); openPanel(dom.createPanel); });

  // --- Submit ---
  dom.createForm.addEventListener('submit', submitActivity);

  // --- Close panels ---
  $$('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      const panel = document.getElementById(btn.dataset.close);
      if (panel) closePanel(panel);
    });
  });
  dom.overlay.addEventListener('click', () => {
    closePanel(dom.createPanel);
    closePanel(dom.detailPanel);
  });

  // --- Join ---
  dom.btnJoin.addEventListener('click', toggleJoin);

  // --- Comments ---
  dom.btnSendComment.addEventListener('click', handleAddComment);
  dom.commentInput.addEventListener('keydown', e => { if (e.key === 'Enter') handleAddComment(); });

  // --- Auth: Sign Up ---
  const validateSignup = () => {
    dom.btnSignup.disabled = !(
      dom.signupUsername.value.trim().length >= 2 &&
      dom.signupEmail.value.includes('@') &&
      dom.signupPassword.value.length >= 6
    );
  };
  [dom.signupUsername, dom.signupEmail, dom.signupPassword].forEach(el => el.addEventListener('input', validateSignup));

  dom.btnSignup.addEventListener('click', async () => {
    dom.authError.classList.add('hidden');
    dom.btnSignup.disabled = true;
    dom.btnSignup.textContent = 'Creating...';
    try {
      await signUp(dom.signupEmail.value.trim(), dom.signupPassword.value, dom.signupUsername.value.trim());
      showToast('Account created!', 'success');
    } catch (err) {
      dom.authError.textContent = err.message;
      dom.authError.classList.remove('hidden');
      dom.btnSignup.disabled = false;
    }
    dom.btnSignup.textContent = 'Create Account';
  });

  // --- Auth: Sign In ---
  const validateSignin = () => {
    dom.btnSignin.disabled = !(
      dom.signinEmail.value.includes('@') &&
      dom.signinPassword.value.length >= 6
    );
  };
  [dom.signinEmail, dom.signinPassword].forEach(el => el.addEventListener('input', validateSignin));

  dom.btnSignin.addEventListener('click', async () => {
    dom.authError.classList.add('hidden');
    dom.btnSignin.disabled = true;
    dom.btnSignin.textContent = 'Signing in...';
    try {
      await signIn(dom.signinEmail.value.trim(), dom.signinPassword.value);
    } catch (err) {
      dom.authError.textContent = err.message;
      dom.authError.classList.remove('hidden');
      dom.btnSignin.disabled = false;
    }
    dom.btnSignin.textContent = 'Sign In';
  });

  // --- Auth: Toggle forms ---
  dom.btnShowSignin.addEventListener('click', () => {
    dom.authSignup.classList.add('hidden');
    dom.authSignin.classList.remove('hidden');
    dom.authError.classList.add('hidden');
  });
  dom.btnShowSignup.addEventListener('click', () => {
    dom.authSignin.classList.add('hidden');
    dom.authSignup.classList.remove('hidden');
    dom.authError.classList.add('hidden');
  });

  // Enter key for auth
  dom.signupPassword.addEventListener('keydown', e => { if (e.key === 'Enter' && !dom.btnSignup.disabled) dom.btnSignup.click(); });
  dom.signinPassword.addEventListener('keydown', e => { if (e.key === 'Enter' && !dom.btnSignin.disabled) dom.btnSignin.click(); });

  // --- User menu ---
  dom.btnUser.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!currentUser) { openModal(dom.authModal); return; }
    const isOpen = !dom.userMenu.classList.contains('hidden');
    if (isOpen) {
      dom.userMenu.classList.add('hidden');
    } else {
      dom.menuAvatar.textContent = avatarInitial(currentUser.username);
      dom.menuAvatar.style.background = currentUser.avatarColor;
      dom.menuUsername.textContent = currentUser.username;
      dom.menuEmail.textContent = currentUser.email;
      dom.userMenu.classList.remove('hidden');
    }
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('#user-menu') && !e.target.closest('#btn-user')) {
      dom.userMenu.classList.add('hidden');
    }
  });

  dom.btnSignout.addEventListener('click', async () => {
    dom.userMenu.classList.add('hidden');
    try {
      await authSignOut();
      showToast('Signed out', 'info');
    } catch (err) {
      showToast('Sign out failed', 'error');
    }
  });
}

/* ============================================================
   Utilities
   ============================================================ */
function formatDate(date) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((target - today) / 86400000);

  let dayStr;
  if (diffDays === 0) dayStr = 'Today';
  else if (diffDays === 1) dayStr = 'Tomorrow';
  else dayStr = date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  const timeStr = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return `${dayStr}, ${timeStr}`;
}

function timeAgo(ts) {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return str.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
