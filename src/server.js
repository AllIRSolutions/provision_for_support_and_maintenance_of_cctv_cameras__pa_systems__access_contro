import express from 'express';
import cors from 'cors';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { Anthropic } from '@anthropic-ai/sdk';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

const anthropic = new Anthropic({
  apiKey: ANTHROPIC_API_KEY,
});

app.use(helmet());
app.use(cors());
app.use(express.json());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests from this IP'
});
app.use(limiter);

let db;

async function initializeDatabase() {
  db = await open({
    filename: './security_management.db',
    driver: sqlite3.Database
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'operator',
      department TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_login DATETIME
    );

    CREATE TABLE IF NOT EXISTS cctv_cameras (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      ip_address TEXT,
      status TEXT DEFAULT 'online',
      model TEXT,
      installation_date DATE,
      last_maintenance DATE,
      configuration JSON,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS pa_zones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      location TEXT,
      status TEXT DEFAULT 'active',
      volume_level INTEGER DEFAULT 70,
      speakers_count INTEGER,
      configuration JSON,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS access_doors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      status TEXT DEFAULT 'secured',
      access_level INTEGER DEFAULT 1,
      last_accessed DATETIME,
      controller_ip TEXT,
      configuration JSON,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS access_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      door_id INTEGER,
      access_level INTEGER,
      granted_by INTEGER,
      valid_from DATETIME,
      valid_until DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users (id),
      FOREIGN KEY (door_id) REFERENCES access_doors (id),
      FOREIGN KEY (granted_by) REFERENCES users (id)
    );

    CREATE TABLE IF NOT EXISTS visitors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      id_number TEXT,
      organization TEXT,
      purpose TEXT,
      host_name TEXT,
      badge_number TEXT UNIQUE,
      entry_time DATETIME,
      exit_time DATETIME,
      status TEXT DEFAULT 'registered',
      photo_path TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS maintenance_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_type TEXT NOT NULL,
      equipment_id INTEGER,
      maintenance_type TEXT,
      scheduled_date DATE,
      priority TEXT DEFAULT 'medium',
      assigned_technician INTEGER,
      status TEXT DEFAULT 'scheduled',
      estimated_duration INTEGER,
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (assigned_technician) REFERENCES users (id)
    );

    CREATE TABLE IF NOT EXISTS work_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      equipment_type TEXT,
      equipment_id INTEGER,
      priority TEXT DEFAULT 'medium',
      status TEXT DEFAULT 'open',
      assigned_technician INTEGER,
      created_by INTEGER,
      completed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (assigned_technician) REFERENCES users (id),
      FOREIGN KEY (created_by) REFERENCES users (id)
    );

    CREATE TABLE IF NOT EXISTS security_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_type TEXT NOT NULL,
      severity TEXT DEFAULT 'medium',
      title TEXT NOT NULL,
      description TEXT,
      location TEXT,
      equipment_type TEXT,
      equipment_id INTEGER,
      status TEXT DEFAULT 'active',
      acknowledged_by INTEGER,
      resolved_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      acknowledged_at DATETIME,
      resolved_at DATETIME,
      FOREIGN KEY (acknowledged_by) REFERENCES users (id),
      FOREIGN KEY (resolved_by) REFERENCES users (id)
    );

    CREATE TABLE IF NOT EXISTS security_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_type TEXT NOT NULL,
      severity TEXT DEFAULT 'medium',
      title TEXT NOT NULL,
      description TEXT,
      location TEXT,
      reported_by INTEGER,
      status TEXT DEFAULT 'open',
      assigned_to INTEGER,
      resolved_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (reported_by) REFERENCES users (id),
      FOREIGN KEY (assigned_to) REFERENCES users (id)
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      zones TEXT NOT NULL,
      priority TEXT DEFAULT 'normal',
      scheduled_time DATETIME,
      duration INTEGER,
      created_by INTEGER,
      status TEXT DEFAULT 'sent',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users (id)
    );

    CREATE TABLE IF NOT EXISTS compliance_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_type TEXT NOT NULL,
      period_start DATE,
      period_end DATE,
      generated_by INTEGER,
      status TEXT DEFAULT 'generated',
      file_path TEXT,
      summary JSON,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (generated_by) REFERENCES users (id)
    );

    CREATE TABLE IF NOT EXISTS ai_predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_type TEXT NOT NULL,
      equipment_id INTEGER,
      prediction_type TEXT,
      confidence_score REAL,
      predicted_date DATE,
      recommendations TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await seedDatabase();
}

async function seedDatabase() {
  const userCount = await db.get('SELECT COUNT(*) as count FROM users');
  if (userCount.count === 0) {
    const hashedPassword = await bcrypt.hash('admin123', 10);
    await db.run(`
      INSERT INTO users (username, email, password_hash, role, department) 
      VALUES ('admin', 'admin@sagov.za', ?, 'administrator', 'Security Operations')
    `, [hashedPassword]);

    await db.run(`
      INSERT INTO cctv_cameras (name, location, ip_address, status, model) VALUES
      ('Camera-01', 'Main Entrance', '192.168.1.101', 'online', 'Hikvision DS-2CD2043G0-I'),
      ('Camera-02', 'Lobby Area', '192.168.1.102', 'online', 'Axis P3245-LV'),
      ('Camera-03', 'Parking Lot', '192.168.1.103', 'maintenance', 'Dahua IPC-HFW4831E-SE')
    `);

    await db.run(`
      INSERT INTO pa_zones (name, description, location, status, volume_level, speakers_count) VALUES
      ('Zone-1', 'Main Building Ground Floor', 'Ground Floor', 'active', 75, 8),
      ('Zone-2', 'Upper Floors', 'Floors 2-5', 'active', 70, 12),
      ('Zone-3', 'Parking Area', 'Outdoor Parking', 'active', 80, 6)
    `);

    await db.run(`
      INSERT INTO access_doors (name, location, status, access_level, controller_ip) VALUES
      ('Main Entrance', 'Building Front', 'secured', 1, '192.168.1.201'),
      ('Executive Wing', 'Floor 3 East', 'secured', 3, '192.168.1.202'),
      ('Server Room', 'Basement Level B1', 'secured', 4, '192.168.1.203')
    `);
  }
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid token' });
    }
    req.user = user;
    next();
  });
}

function authorizeRole(roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    service: 'SA Gov Security Management System'
  });
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }

    const user = await db.get('SELECT * FROM users WHERE username = ?', [username]);
    
    if (!user || !await bcrypt.compare(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    await db.run('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);

    const token = jwt.sign(
      { 
        id: user.id, 
        username: user.username, 
        role: user.role 
      },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        department: user.department
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Authentication failed' });
  }
});

app.get('/api/users', authenticateToken, authorizeRole(['administrator', 'manager']), async (req, res) => {
  try {
    const users = await db.all(`
      SELECT id, username, email, role, department, created_at, last_login 
      FROM users ORDER BY created_at DESC
    `);
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve users' });
  }
});

app.get('/api/cctv/cameras', authenticateToken, async (req, res) => {
  try {
    const cameras = await db.all('SELECT * FROM cctv_cameras ORDER BY name');
    res.json(cameras);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve cameras' });
  }
});

app.post('/api/cctv/cameras/:id/configure', authenticateToken, authorizeRole(['administrator', 'technician']), async (req, res) => {
  try {
    const { id } = req.params;
    const { configuration } = req.body;

    const result = await db.run(
      'UPDATE cctv_cameras SET configuration = ? WHERE id = ?',
      [JSON.stringify(configuration), id]
    );

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Camera not found' });
    }

    res.json({ message: 'Camera configuration updated successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update camera configuration' });
  }
});

app.get('/api/pa/zones', authenticateToken, async (req, res) => {
  try {
    const zones = await db.all('SELECT * FROM pa_zones ORDER BY name');
    res.json(zones);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve PA zones' });
  }
});

app.post('/api/pa/announcement', authenticateToken, authorizeRole(['administrator', 'operator']), async (req, res) => {
  try {
    const { title, message, zones, priority, duration } = req.body;

    if (!title || !message || !zones || zones.length === 0) {
      return res.status(400).json({ error: 'Title, message, and zones are required' });
    }

    const result = await db.run(
      `INSERT INTO announcements (title, message, zones, priority, duration, created_by, scheduled_time) 
       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [title, message, JSON.stringify(zones), priority || 'normal', duration || 30, req.user.id]
    );

    res.json({ 
      message: 'Announcement broadcasted successfully',
      announcementId: result.lastID
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to broadcast announcement' });
  }
});

app.get('/api/access/doors', authenticateToken, async (req, res) => {
  try {
    const doors = await db.all('SELECT * FROM access_doors ORDER BY name');
    res.json(doors);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve doors' });
  }
});

app.post('/api/access/permissions', authenticateToken, authorizeRole(['administrator', 'security']), async (req, res) => {
  try {
    const { user_id, door_id, access_level, valid_from, valid_until } = req.body;

    if (!user_id || !door_id || !access_level) {
      return res.status(400).json({ error: 'User ID, door ID, and access level are required' });
    }

    const result = await db.run(
      `INSERT INTO access_permissions (user_id, door_id, access_level, granted_by, valid_from, valid_until)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [user_id, door_id, access_level, req.user.id, valid_from, valid_until]
    );

    res.json({ 
      message: 'Access permission granted successfully',
      permissionId: result.lastID
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to grant access permission' });
  }
});

app.get('/api/visitors', authenticateToken, async (req, res) => {
  try {
    const { status } = req.query;
    let query = 'SELECT * FROM visitors