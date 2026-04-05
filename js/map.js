/* ============================================================
   NearMe — Map Module (Leaflet)
   ============================================================ */

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { getCategoryById } from './data.js';

let map;
let markerClusterGroup;
let userMarker;
let markerMap = new Map();     // id → L.Marker
let onMarkerClick = null;

/* ------------------------------------------------------------ */
/*  Dark tile layer                                              */
/* ------------------------------------------------------------ */
const TILE_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>';

/* ------------------------------------------------------------ */
/*  Init                                                         */
/* ------------------------------------------------------------ */
export function initMap(center = [12.9716, 77.5946], zoom = 14) {
  map = L.map('map', {
    center,
    zoom,
    zoomControl: false,
    attributionControl: true,
    maxZoom: 18,
    minZoom: 3,
  });

  L.tileLayer(TILE_URL, {
    attribution: TILE_ATTR,
    subdomains: 'abcd',
    maxZoom: 19,
  }).addTo(map);

  markerClusterGroup = L.markerClusterGroup({
    maxClusterRadius: 50,
    spiderfyOnMaxZoom: true,
    showCoverageOnHover: false,
    zoomToBoundsOnClick: true,
    iconCreateFunction(cluster) {
      const count = cluster.getChildCount();
      return L.divIcon({
        html: `<div class="cluster-marker">${count}</div>`,
        className: 'marker-cluster',
        iconSize: [44, 44],
      });
    },
  });

  map.addLayer(markerClusterGroup);
  return map;
}

/* ------------------------------------------------------------ */
/*  Create custom marker icon                                    */
/* ------------------------------------------------------------ */
function createMarkerIcon(category) {
  const cat = getCategoryById(category);
  return L.divIcon({
    html: `
      <div class="marker-pin" style="background: ${cat.color}">
        <span class="marker-emoji">${cat.emoji}</span>
      </div>`,
    className: 'custom-marker marker-appear',
    iconSize: [44, 44],
    iconAnchor: [22, 44],
    popupAnchor: [0, -44],
  });
}

/* ------------------------------------------------------------ */
/*  Add / remove activity markers                                */
/* ------------------------------------------------------------ */
export function setMarkers(activities, clickHandler) {
  onMarkerClick = clickHandler;
  markerClusterGroup.clearLayers();
  markerMap.clear();

  activities.forEach(a => {
    const marker = L.marker([a.lat, a.lng], {
      icon: createMarkerIcon(a.category),
    });

    marker.on('click', () => onMarkerClick?.(a.id));
    markerMap.set(a.id, marker);
    markerClusterGroup.addLayer(marker);
  });
}

export function addSingleMarker(activity) {
  const marker = L.marker([activity.lat, activity.lng], {
    icon: createMarkerIcon(activity.category),
  });
  marker.on('click', () => onMarkerClick?.(activity.id));
  markerMap.set(activity.id, marker);
  markerClusterGroup.addLayer(marker);
}

/* ------------------------------------------------------------ */
/*  User location marker                                         */
/* ------------------------------------------------------------ */
export function setUserLocation(latlng) {
  if (userMarker) {
    userMarker.setLatLng(latlng);
  } else {
    const icon = L.divIcon({
      html: `<div class="user-location-marker"><div class="user-pulse"></div><div class="user-dot"></div></div>`,
      className: '',
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });
    userMarker = L.marker(latlng, { icon, zIndexOffset: 1000 }).addTo(map);
  }
}

/* ------------------------------------------------------------ */
/*  Center and helpers                                           */
/* ------------------------------------------------------------ */
export function flyTo(latlng, zoom = 16) {
  map.flyTo(latlng, zoom, { duration: 0.8 });
}

export function panTo(latlng) {
  map.panTo(latlng, { animate: true, duration: 0.6 });
}

export function getCenter() {
  const c = map.getCenter();
  return [c.lat, c.lng];
}

export function getMap() {
  return map;
}

export function onMapClick(handler) {
  map.on('click', e => handler([e.latlng.lat, e.latlng.lng]));
}

export function offMapClick() {
  map.off('click');
}

/* ------------------------------------------------------------ */
/*  Range circle overlay                                         */
/* ------------------------------------------------------------ */
let rangeCircle = null;

export function setRangeCircle(latlng, radiusKm) {
  if (rangeCircle) {
    rangeCircle.setLatLng(latlng);
    rangeCircle.setRadius(radiusKm * 1000);
  } else {
    rangeCircle = L.circle(latlng, {
      radius: radiusKm * 1000,
      color: '#00CEC9',
      weight: 1.5,
      opacity: 0.5,
      fillColor: '#00CEC9',
      fillOpacity: 0.06,
      dashArray: '6, 4',
      interactive: false,
    }).addTo(map);
  }
}

export function removeRangeCircle() {
  if (rangeCircle) {
    map.removeLayer(rangeCircle);
    rangeCircle = null;
  }
}

/* ------------------------------------------------------------ */
/*  Distance calculation (Haversine)                             */
/* ------------------------------------------------------------ */
export function distanceKm(a, b) {
  const R = 6371;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

export function formatDistance(km) {
  if (km < 1) return `${Math.round(km * 1000)}m`;
  return `${km.toFixed(1)}km`;
}
