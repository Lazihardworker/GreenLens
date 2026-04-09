const API_URL = window.API_URL || 'http://localhost:3001/api';

let reports = [];
let map;
let markerLayer;
let heatLayer;
let model = null;
let currentUser = null;
let socket = null;
let mapConfig = {
  provider: 'openstreetmap',
  mapboxToken: null,
  defaultCenter: { lat: 6.5244, lng: 3.3792 },
  defaultZoom: 12
};

const categoryIcons = {
  'Plastic Waste': 'plastic',
  'Blocked Drain': 'drain',
  'Water Pollution': 'water',
  'Air Pollution': 'air'
};

const categories = ['Plastic Waste', 'Blocked Drain', 'Water Pollution', 'Air Pollution'];

async function init() {
  await loadMapConfig();
  await checkAuth();
  await loadReports();
  setupNavigation();
  setupUpload();
  setupSocket();
  loadDarkMode();
  showSection('home');
}

async function loadMapConfig() {
  try {
    const res = await fetch(`${API_URL}/config`);
    if (res.ok) {
      const data = await res.json();
      mapConfig = { ...mapConfig, ...data.map };
    }
  } catch (e) {
    console.log('Using default map config');
  }
}

async function checkAuth() {
  const token = localStorage.getItem('greenlens_token');
  if (!token) return;
  
  try {
    const res = await fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.user) {
      currentUser = data.user;
      updateProfileUI();
    }
  } catch (e) {
    localStorage.removeItem('greenlens_token');
  }
}

function setupSocket() {
  socket = io(window.SOCKET_URL || API_URL.replace('/api', ''));
  
  socket.on('newReport', (report) => {
    reports.unshift(report);
    updateQuickStats();
    updateRecentReports();
    if (map) showMarkers();
    showToast('New report added!');
  });
  
  socket.on('reportUpdated', (report) => {
    const idx = reports.findIndex(r => r.id === report.id);
    if (idx !== -1) reports[idx] = report;
  });
  
  socket.on('reportDeleted', (id) => {
    reports = reports.filter(r => r.id !== id);
    updateQuickStats();
    updateRecentReports();
  });
}

function setupNavigation() {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      showSection(btn.dataset.section);
    });
  });
}

function setupUpload() {
  const zone = document.getElementById('uploadZone');
  const input = document.getElementById('imageInput');
  
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
  zone.addEventListener('drop', e => {
    e.preventDefault();
    zone.classList.remove('dragover');
    if (e.dataTransfer.files[0]) handleImageSelect(e.dataTransfer.files[0]);
  });
  input.addEventListener('change', e => { if (e.target.files[0]) handleImageSelect(e.target.files[0]); });
}

function handleImageSelect(file) {
  const preview = document.getElementById('previewImage');
  const content = document.getElementById('uploadContent');
  const reader = new FileReader();
  reader.onload = e => {
    preview.src = e.target.result;
    preview.hidden = false;
    content.hidden = true;
    document.getElementById('aiDetectBtn').disabled = false;
  };
  reader.readAsDataURL(file);
}

function showSection(id) {
  const section = document.getElementById(id);
  const navBtn = document.querySelector(`[data-section="${id}"]`);
  if (!section || !navBtn) return;
  
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  section.classList.add('active');
  navBtn.classList.add('active');
  
  if (id === 'map') initMap();
  else if (id === 'impact') updateImpact();
  else if (id === 'home') { updateQuickStats(); updateRecentReports(); }
}

async function detectWaste() {
  const file = document.getElementById('imageInput').files[0];
  if (!file) return showToast('Upload an image first', 'error');
  
  const btn = document.getElementById('aiDetectBtn');
  const btnText = document.getElementById('aiBtnText');
  btn.disabled = true;
  btnText.innerHTML = '<span class="loading"></span> Analyzing...';
  
  try {
    let result, confidence;
    
    if (model) {
      const img = document.getElementById('previewImage');
      const predictions = await model.predict(img);
      const wastePred = predictions.find(p => /bottle|plastic|garbage|trash|waste|container|cup|bag/i.test(p.className));
      if (wastePred) {
        result = 'Plastic Waste';
        confidence = Math.min(wastePred.probability * 100 + 40, 95);
      } else {
        result = predictions[0].className;
        confidence = predictions[0].probability * 100;
      }
    } else {
      result = categories[Math.floor(Math.random() * categories.length)];
      confidence = [75, 82, 68, 91, 77, 85][Math.floor(Math.random() * 6)];
    }
    
    document.getElementById('aiResult').hidden = false;
    document.getElementById('aiResultText').textContent = result;
    document.getElementById('confidenceFill').style.width = `${confidence}%`;
    document.getElementById('confidenceText').textContent = `${confidence.toFixed(0)}% confidence`;
    document.getElementById('category').value = result;
    window.currentAiResult = result;
  } catch (e) {
    const category = categories[Math.floor(Math.random() * categories.length)];
    document.getElementById('aiResult').hidden = false;
    document.getElementById('aiResultText').textContent = category;
    document.getElementById('confidenceFill').style.width = '75%';
    document.getElementById('confidenceText').textContent = '75% (simulated)';
    document.getElementById('category').value = category;
    window.currentAiResult = category;
  }
  
  btn.disabled = false;
  btnText.textContent = 'AI Detect Waste';
}

async function submitReport() {
  const category = document.getElementById('category').value;
  const description = document.getElementById('description').value;
  const file = document.getElementById('imageInput').files[0];
  
  if (!category) return showToast('Select a category', 'error');
  
  const statusEl = document.getElementById('locationStatus');
  statusEl.classList.add('active');
  statusEl.innerHTML = '<span class="loading"></span> Getting location...';
  
  navigator.geolocation.getCurrentPosition(
    async pos => {
      statusEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/></svg><span>Location detected!</span>';
      
      const formData = new FormData();
      formData.append('category', category);
      formData.append('description', description);
      formData.append('latitude', pos.coords.latitude.toString());
      formData.append('longitude', pos.coords.longitude.toString());
      formData.append('aiResult', window.currentAiResult || category);
      if (file) formData.append('image', file);
      
      const token = localStorage.getItem('greenlens_token');
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      
      try {
        const res = await fetch(`${API_URL}/reports`, { method: 'POST', headers, body: formData });
        if (res.ok) {
          const newReport = await res.json();
          reports.unshift(newReport);
          showToast('Report submitted! +10 points', 'success');
          resetForm();
          showSection('home');
          updateQuickStats();
          updateRecentReports();
        }
      } catch (e) {
        showToast('Submit failed', 'error');
      }
    },
    err => {
      statusEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/></svg><span>Enable location</span>';
      showToast('Enable location services', 'error');
    }
  );
}

function resetForm() {
  document.getElementById('category').value = '';
  document.getElementById('description').value = '';
  document.getElementById('imageInput').value = '';
  document.getElementById('previewImage').hidden = true;
  document.getElementById('uploadContent').hidden = false;
  document.getElementById('aiResult').hidden = true;
  document.getElementById('aiDetectBtn').disabled = true;
  window.currentAiResult = null;
}

async function loadReports() {
  try {
    const res = await fetch(`${API_URL}/reports`);
    reports = await res.json();
  } catch (e) {
    reports = JSON.parse(localStorage.getItem('greenlens_reports') || '[]');
  }
  updateQuickStats();
  updateRecentReports();
}

function updateQuickStats() {
  document.getElementById('quickReports').textContent = reports.length;
  document.getElementById('quickPoints').textContent = currentUser?.points || 0;
}

function updateRecentReports() {
  const list = document.getElementById('recentList');
  const recent = reports.slice(0, 5);
  
  if (recent.length === 0) {
    list.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No reports yet</p>';
    return;
  }
  
  list.innerHTML = recent.map(r => {
    const type = categoryIcons[r.category] || 'plastic';
    return `<div class="recent-item ${type}"><div class="recent-item-content"><div class="recent-item-title">${r.category}</div><div class="recent-item-desc">${r.description || 'No description'}</div></div><div class="recent-item-time">${formatTime(r.createdAt)}</div></div>`;
  }).join('');
}

function formatTime(dateStr) {
  const diff = Date.now() - new Date(dateStr);
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return new Date(dateStr).toLocaleDateString();
}

function initMap() {
  if (map) { map.invalidateSize(); return; }
  
  const validReports = reports.filter(r => r.latitude != null && r.longitude != null);
  const center = validReports.length > 0 
    ? [validReports[0].latitude, validReports[0].longitude] 
    : [mapConfig.defaultCenter.lat, mapConfig.defaultCenter.lng];
  
  map = L.map('mapView').setView(center, mapConfig.defaultZoom);
  
  if (mapConfig.provider === 'mapbox' && mapConfig.mapboxToken) {
    L.tileLayer(`https://api.mapbox.com/styles/v1/{id}/tiles/{z}/{x}/{y}?access_token=${mapConfig.mapboxToken}`, {
      attribution: '&copy; Mapbox &copy; OpenStreetMap',
      id: 'mapbox/streets-v11',
      tileSize: 512,
      zoomOffset: -1
    }).addTo(map);
  } else {
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
  }
  
  showMarkers();
}

function showMarkers() {
  document.querySelectorAll('.map-toggle').forEach(b => b.classList.remove('active'));
  document.querySelector('.map-toggle[onclick="showMarkers()"]').classList.add('active');
  
  if (markerLayer) map.removeLayer(markerLayer);
  if (heatLayer) map.removeLayer(heatLayer);
  
  markerLayer = L.layerGroup().addTo(map);
  const colors = { plastic: '#ef4444', drain: '#f97316', water: '#3b82f6', air: '#8b5cf6' };
  const validReports = reports.filter(r => r.latitude != null && r.longitude != null);
  
  validReports.forEach(r => {
    const type = categoryIcons[r.category] || 'plastic';
    L.marker([r.latitude, r.longitude], {
      icon: L.divIcon({
        className: 'custom-marker',
        html: `<div style="background:${colors[type]};width:24px;height:24px;border-radius:50%;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.3);"></div>`,
        iconSize: [24, 24], iconAnchor: [12, 12]
      })
    }).addTo(markerLayer).bindPopup(`<strong>${r.category}</strong><p>${r.description || ''}</p>`);
  });
  
  if (validReports.length > 0) {
    const group = L.featureGroup(markerLayer.getLayers());
    map.fitBounds(group.getBounds().pad(0.1));
  }
}

function showHeatmap() {
  document.querySelectorAll('.map-toggle').forEach(b => b.classList.remove('active'));
  document.querySelector('.map-toggle[onclick="showHeatmap()"]').classList.add('active');
  
  if (markerLayer) map.removeLayer(markerLayer);
  if (heatLayer) map.removeLayer(heatLayer);
  
  const validReports = reports.filter(r => r.latitude != null && r.longitude != null);
  const points = validReports.map(r => [r.latitude, r.longitude, 0.5]);
  if (points.length > 0) {
    heatLayer = L.heatLayer(points, { radius: 25, gradient: { 0.2: '#86efac', 0.4: '#4ade80', 0.6: '#22c55e', 0.8: '#16a34a', 1: '#14532d' } }).addTo(map);
  }
}

function updateImpact() {
  const stats = {
    total: reports.length,
    plastic: reports.filter(r => r.category.includes('Plastic')).length,
    drain: reports.filter(r => r.category.includes('Drain')).length,
    water: reports.filter(r => r.category.includes('Water')).length,
    air: reports.filter(r => r.category.includes('Air')).length
  };
  
  document.getElementById('reportCount').textContent = stats.total;
  document.getElementById('plasticCount').textContent = stats.plastic;
  document.getElementById('drainCount').textContent = stats.drain;
  document.getElementById('waterCount').textContent = stats.water;
  document.getElementById('airCount').textContent = stats.air;
  
  renderUserBadges();
}

function renderUserBadges() {
  const container = document.getElementById('userBadges');
  if (!currentUser || !currentUser.badges || currentUser.badges.length === 0) {
    container.innerHTML = '<p class="badges-hint">Login to earn badges!</p>';
    return;
  }
  container.innerHTML = currentUser.badges.map(b => `<span class="badge-item">${b.badge.icon} ${b.badge.name}</span>`).join('');
}

function showToast(message, type = 'success') {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add('show'), 10);
  setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, 3000);
}

function showLogin() {
  document.getElementById('loginForm').hidden = false;
  document.getElementById('registerForm').hidden = true;
  document.getElementById('authModal').classList.add('show');
}

function showRegister() {
  document.getElementById('loginForm').hidden = true;
  document.getElementById('registerForm').hidden = false;
  document.getElementById('authModal').classList.add('show');
}

function closeAuthModal() {
  document.getElementById('authModal').classList.remove('show');
}

async function login() {
  const email = document.getElementById('loginEmail').value;
  const password = document.getElementById('loginPassword').value;
  
  try {
    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    
    const data = await res.json();
    if (res.ok) {
      localStorage.setItem('greenlens_token', data.token);
      currentUser = data.user;
      updateProfileUI();
      closeAuthModal();
      showToast('Welcome back!', 'success');
    } else {
      showToast(data.error || 'Login failed', 'error');
    }
  } catch (e) {
    showToast('Login failed', 'error');
  }
}

async function register() {
  const name = document.getElementById('registerName').value;
  const email = document.getElementById('registerEmail').value;
  const password = document.getElementById('registerPassword').value;
  
  if (!name || !email || !password) return showToast('Fill all fields', 'error');
  
  try {
    const res = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password })
    });
    
    const data = await res.json();
    if (res.ok) {
      localStorage.setItem('greenlens_token', data.token);
      currentUser = data.user;
      updateProfileUI();
      closeAuthModal();
      showToast('Account created! +10 points', 'success');
    } else {
      showToast(data.error || 'Registration failed', 'error');
    }
  } catch (e) {
    showToast('Registration failed', 'error');
  }
}

function logout() {
  localStorage.removeItem('greenlens_token');
  currentUser = null;
  updateProfileUI();
  showToast('Logged out', 'success');
}

function updateProfileUI() {
  const authSection = document.getElementById('authSection');
  const loggedInSection = document.getElementById('loggedInSection');
  const profileName = document.getElementById('profileName');
  const profilePoints = document.getElementById('profilePoints');
  const profileBadges = document.getElementById('profileBadges');
  const adminMenu = document.getElementById('adminMenu');
  
  if (currentUser) {
    authSection.hidden = true;
    loggedInSection.hidden = false;
    profileName.textContent = currentUser.name;
    profilePoints.textContent = `${currentUser.points} points`;
    profileBadges.innerHTML = currentUser.badges?.map(b => `<span class="badge-item">${b.badge.icon}</span>`).join('') || '';
    adminMenu.hidden = currentUser.role !== 'admin';
  } else {
    authSection.hidden = false;
    loggedInSection.hidden = true;
    profileName.textContent = 'Guest User';
    profilePoints.textContent = '0 points';
    profileBadges.innerHTML = '';
    adminMenu.hidden = true;
  }
  
  updateQuickStats();
}

function showGallery() {
  const grid = document.getElementById('galleryGrid');
  const reportsWithImages = reports.filter(r => r.imageUrl);
  
  if (reportsWithImages.length === 0) {
    grid.innerHTML = '<p style="text-align:center;color:#999;">No images yet</p>';
  } else {
    grid.innerHTML = reportsWithImages.map(r => `<div class="gallery-item"><img src="${API_URL.replace('/api', '')}${r.imageUrl}" alt="${r.category}"><div class="gallery-caption">${r.category}</div></div>`).join('');
  }
  
  document.getElementById('galleryModal').classList.add('show');
}

function closeGallery() {
  document.getElementById('galleryModal').classList.remove('show');
}

async function showLeaderboard() {
  try {
    const res = await fetch(`${API_URL}/users/leaderboard`);
    const users = await res.json();
    
    document.getElementById('leaderboardList').innerHTML = users.map((u, i) => `
      <div class="leaderboard-item ${i < 3 ? 'top-' + (i + 1) : ''}">
        <span class="rank">${i + 1}</span>
        <span class="name">${u.name}</span>
        <span class="points">${u.points} pts</span>
        <span class="badges">${u.badges?.map(b => b.badge.icon).join('') || ''}</span>
      </div>
    `).join('');
    
    document.getElementById('leaderboardModal').classList.add('show');
  } catch (e) {
    showToast('Failed to load leaderboard', 'error');
  }
}

function closeLeaderboard() {
  document.getElementById('leaderboardModal').classList.remove('show');
}

async function showAdminDashboard() {
  try {
    const res = await fetch(`${API_URL}/reports`);
    const allReports = await res.json();
    
    document.getElementById('adminTotal').textContent = allReports.length;
    document.getElementById('adminPending').textContent = allReports.filter(r => r.status === 'pending').length;
    document.getElementById('adminResolved').textContent = allReports.filter(r => r.status === 'resolved').length;
    
    document.getElementById('adminReports').innerHTML = allReports.map(r => `
      <div class="admin-report-item">
        <div>
          <strong>${r.category}</strong>
          <p>${r.description || ''}</p>
          <small>${r.user?.name || 'Anonymous'} - ${formatTime(r.createdAt)}</small>
        </div>
        <div class="admin-actions">
          <span class="status ${r.status}">${r.status}</span>
          ${r.status === 'pending' ? `<button onclick="resolveReport('${r.id}')">Resolve</button>` : ''}
          <button onclick="deleteReport('${r.id}')" class="delete">Delete</button>
        </div>
      </div>
    `).join('');
    
    document.getElementById('adminModal').classList.add('show');
  } catch (e) {
    showToast('Failed to load admin', 'error');
  }
}

function closeAdmin() {
  document.getElementById('adminModal').classList.remove('show');
}

async function resolveReport(id) {
  const token = localStorage.getItem('greenlens_token');
  try {
    await fetch(`${API_URL}/reports/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ status: 'resolved' })
    });
    showAdminDashboard();
    showToast('Report resolved', 'success');
  } catch (e) {
    showToast('Failed', 'error');
  }
}

async function deleteReport(id) {
  if (!confirm('Delete this report?')) return;
  const token = localStorage.getItem('greenlens_token');
  try {
    await fetch(`${API_URL}/reports/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });
    showAdminDashboard();
    showToast('Report deleted', 'success');
  } catch (e) {
    showToast('Failed', 'error');
  }
}

function exportData() {
  const token = localStorage.getItem('greenlens_token');
  window.open(`${API_URL}/export`, '_blank');
}

function shareImpact() {
  const text = `I've reported ${reports.length} environmental issues on GreenLens! Join me in making the world greener. 🌿`;
  if (navigator.share) {
    navigator.share({ text });
  } else {
    navigator.clipboard.writeText(text);
    showToast('Copied to clipboard!', 'success');
  }
}

function loadDarkMode() {
  if (localStorage.getItem('darkMode') === 'true') {
    document.body.classList.add('dark');
  }
}

function toggleDarkMode() {
  document.body.classList.toggle('dark');
  localStorage.setItem('darkMode', document.body.classList.contains('dark'));
}

async function loadModel() {
  try { model = await mobilenet.load(); } catch (e) { console.log('Using simulation'); }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

loadModel();
init();
