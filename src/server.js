import express from 'express';
import cors from 'cors';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

let db;

async function initDatabase() {
  try {
    db = await open({
      filename: join(__dirname, 'sa_security_system.db'),
      driver: sqlite3.Database
    });

    await db.exec(`
      CREATE TABLE IF NOT EXISTS cameras (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        location TEXT NOT NULL,
        ip_address TEXT UNIQUE,
        status TEXT DEFAULT 'active',
        recording_enabled BOOLEAN DEFAULT 1,
        last_maintenance DATE,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS pa_zones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        zone_name TEXT NOT NULL,
        location TEXT NOT NULL,
        speakers_count INTEGER DEFAULT 0,
        status TEXT DEFAULT 'active',
        last_test_date DATE,
        emergency_enabled BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS access_doors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        door_name TEXT NOT NULL,
        location TEXT NOT NULL,
        access_type TEXT DEFAULT 'card',
        status TEXT DEFAULT 'active',
        security_level INTEGER DEFAULT 1,
        last_access DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS visitors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visitor_name TEXT NOT NULL,
        id_number TEXT NOT NULL,
        company TEXT,
        purpose TEXT,
        host_name TEXT NOT NULL,
        entry_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        exit_time DATETIME,
        status TEXT DEFAULT 'active',
        badge_number TEXT,
        photo_path TEXT
      );

      CREATE TABLE IF NOT EXISTS maintenance_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_type TEXT NOT NULL,
        asset_id INTEGER NOT NULL,
        maintenance_type TEXT NOT NULL,
        scheduled_date DATE NOT NULL,
        completed_date DATE,
        technician_id TEXT,
        status TEXT DEFAULT 'pending',
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS incidents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_type TEXT NOT NULL,
        location TEXT NOT NULL,
        description TEXT NOT NULL,
        severity TEXT DEFAULT 'medium',
        status TEXT DEFAULT 'open',
        reported_by TEXT NOT NULL,
        assigned_to TEXT,
        occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        resolved_at DATETIME
      );

      CREATE TABLE IF NOT EXISTS assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_name TEXT NOT NULL,
        asset_type TEXT NOT NULL,
        model TEXT,
        serial_number TEXT UNIQUE,
        purchase_date DATE,
        warranty_expiry DATE,
        status TEXT DEFAULT 'active',
        location TEXT NOT NULL,
        last_maintenance DATE,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS service_contracts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_name TEXT NOT NULL,
        vendor_name TEXT NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        contract_value DECIMAL(15,2),
        sla_uptime DECIMAL(5,2) DEFAULT 99.5,
        status TEXT DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS access_permissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        door_id INTEGER NOT NULL,
        permission_level INTEGER DEFAULT 1,
        granted_by TEXT NOT NULL,
        granted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME,
        status TEXT DEFAULT 'active',
        FOREIGN KEY (door_id) REFERENCES access_doors (id)
      );

      CREATE TABLE IF NOT EXISTS broadcasts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        broadcast_type TEXT NOT NULL,
        zones TEXT NOT NULL,
        message TEXT NOT NULL,
        initiated_by TEXT NOT NULL,
        start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        end_time DATETIME,
        status TEXT DEFAULT 'active'
      );
    `);

    await seedInitialData();
    console.log('Database initialized successfully');
  } catch (error) {
    console.error('Database initialization failed:', error);
    process.exit(1);
  }
}

async function seedInitialData() {
  const cameraCount = await db.get('SELECT COUNT(*) as count FROM cameras');
  if (cameraCount.count === 0) {
    await db.exec(`
      INSERT INTO cameras (name, location, ip_address, status) VALUES
      ('Main Entrance Camera', 'Building A - Entrance', '192.168.1.100', 'active'),
      ('Lobby Camera 1', 'Building A - Lobby', '192.168.1.101', 'active'),
      ('Parking Camera 1', 'Parking Lot A', '192.168.1.102', 'active');

      INSERT INTO pa_zones (zone_name, location, speakers_count, status) VALUES
      ('Main Building', 'Building A All Floors', 25, 'active'),
      ('Parking Area', 'External Parking Lots', 8, 'active'),
      ('Emergency Exits', 'All Emergency Routes', 12, 'active');

      INSERT INTO access_doors (door_name, location, access_type, security_level) VALUES
      ('Main Entrance', 'Building A Main Door', 'biometric', 3),
      ('Server Room', 'Building A Floor 3', 'card', 5),
      ('General Office', 'Building A Floor 2', 'card', 2);

      INSERT INTO assets (asset_name, asset_type, model, serial_number, location, status) VALUES
      ('Primary CCTV Server', 'Server', 'Dell PowerEdge R740', 'SRV001', 'Server Room A', 'active'),
      ('PA Control Unit', 'Audio Equipment', 'Bosch PRAESENSA', 'PA001', 'Control Room', 'active'),
      ('Access Control Panel', 'Security Hardware', 'HID VertX V1000', 'AC001', 'Security Office', 'active');
    `);
  }
}

async function callAnthropicAPI(prompt) {
  const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  
  if (!ANTHROPIC_API_KEY) {
    throw new Error('Anthropic API key not configured');
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-3-sonnet-20240229',
      max_tokens: 1000,
      messages: [{
        role: 'user',
        content: prompt
      }]
    })
  });

  if (!response.ok) {
    throw new Error(`Anthropic API error: ${response.status}`);
  }

  const data = await response.json();
  return data.content[0].text;
}

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    service: 'SA Security Infrastructure Management System'
  });
});

app.get('/api/cctv/cameras', async (req, res) => {
  try {
    const cameras = await db.all(`
      SELECT c.*, 
        CASE 
          WHEN c.last_maintenance IS NULL THEN 'No maintenance recorded'
          WHEN DATE(c.last_maintenance) < DATE('now', '-30 days') THEN 'Maintenance due'
          ELSE 'Up to date'
        END as maintenance_status
      FROM cameras c
      ORDER BY c.location
    `);
    res.json({ success: true, data: cameras });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/cctv/cameras/:id/configure', async (req, res) => {
  try {
    const { id } = req.params;
    const { recording_enabled, resolution, frame_rate } = req.body;

    await db.run(
      'UPDATE cameras SET recording_enabled = ?, last_maintenance = DATE("now") WHERE id = ?',
      [recording_enabled, id]
    );

    res.json({ 
      success: true, 
      message: 'Camera configuration updated successfully',
      data: { camera_id: id, recording_enabled, updated_at: new Date().toISOString() }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/pa/zones', async (req, res) => {
  try {
    const zones = await db.all(`
      SELECT z.*,
        CASE 
          WHEN z.last_test_date IS NULL THEN 'Never tested'
          WHEN DATE(z.last_test_date) < DATE('now', '-7 days') THEN 'Test overdue'
          ELSE 'Test current'
        END as test_status
      FROM pa_zones z
      ORDER BY z.zone_name
    `);
    res.json({ success: true, data: zones });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/pa/broadcast', async (req, res) => {
  try {
    const { broadcast_type, zones, message, initiated_by } = req.body;
    
    const broadcast_id = crypto.randomUUID();
    
    await db.run(
      'INSERT INTO broadcasts (broadcast_type, zones, message, initiated_by) VALUES (?, ?, ?, ?)',
      [broadcast_type, JSON.stringify(zones), message, initiated_by]
    );

    res.json({ 
      success: true, 
      message: 'Broadcast initiated successfully',
      data: { broadcast_id, zones: zones.length, initiated_at: new Date().toISOString() }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/access/doors', async (req, res) => {
  try {
    const doors = await db.all(`
      SELECT d.*,
        COUNT(ap.id) as active_permissions,
        MAX(ap.granted_at) as last_permission_granted
      FROM access_doors d
      LEFT JOIN access_permissions ap ON d.id = ap.door_id AND ap.status = 'active'
      GROUP BY d.id
      ORDER BY d.location
    `);
    res.json({ success: true, data: doors });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/access/permissions', async (req, res) => {
  try {
    const { user_id, door_id, permission_level, granted_by, expires_at } = req.body;
    
    const result = await db.run(
      'INSERT INTO access_permissions (user_id, door_id, permission_level, granted_by, expires_at) VALUES (?, ?, ?, ?, ?)',
      [user_id, door_id, permission_level, granted_by, expires_at]
    );

    res.json({ 
      success: true, 
      message: 'Access permission granted successfully',
      data: { permission_id: result.lastID, user_id, door_id }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/visitors/active', async (req, res) => {
  try {
    const visitors = await db.all(`
      SELECT *,
        ROUND((JULIANDAY('now') - JULIANDAY(entry_time)) * 24, 2) as hours_on_site
      FROM visitors 
      WHERE status = 'active' AND exit_time IS NULL
      ORDER BY entry_time DESC
    `);
    res.json({ success: true, data: visitors, count: visitors.length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/visitors/register', async (req, res) => {
  try {
    const { visitor_name, id_number, company, purpose, host_name } = req.body;
    
    const badge_number = `VIS${Date.now().toString().slice(-6)}`;
    
    const result = await db.run(
      'INSERT INTO visitors (visitor_name, id_number, company, purpose, host_name, badge_number) VALUES (?, ?, ?, ?, ?, ?)',
      [visitor_name, id_number, company, purpose, host_name, badge_number]
    );

    res.json({ 
      success: true, 
      message: 'Visitor registered successfully',
      data: { 
        visitor_id: result.lastID, 
        badge_number, 
        entry_time: new Date().toISOString() 
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/maintenance/schedule', async (req, res) => {
  try {
    const schedule = await db.all(`
      SELECT m.*, a.asset_name, a.location, a.asset_type
      FROM maintenance_schedules m
      LEFT JOIN assets a ON m.asset_id = a.id
      WHERE m.status IN ('pending', 'in_progress')
      ORDER BY m.scheduled_date ASC
    `);
    res.json({ success: true, data: schedule });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/maintenance/request', async (req, res) => {
  try {
    const { asset_type, asset_id, maintenance_type, scheduled_date, notes } = req.body;
    
    const result = await db.run(
      'INSERT INTO maintenance_schedules (asset_type, asset_id, maintenance_type, scheduled_date, notes) VALUES (?, ?, ?, ?, ?)',
      [asset_type, asset_id, maintenance_type, scheduled_date, notes]
    );

    res.json({ 
      success: true, 
      message: 'Maintenance request submitted successfully',
      data: { request_id: result.lastID, scheduled_date }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error