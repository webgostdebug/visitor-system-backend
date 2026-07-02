require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const nodemailer = require('nodemailer'); 
// 🚀 1. ADD THE GEMINI SDK IMPORT
const { GoogleGenAI } = require('@google/genai');

const prisma = new PrismaClient();
const app = express();

app.use(cors());
app.use(express.json());

// 🚀 2. INITIALIZE THE AI WITH YOUR KEY FROM .env
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// --- EMAIL CONFIGURATION ---
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { 
    user: 'raghulmythrii@gmail.com', 
    pass: 'ydyymzaiqxqxybdz' 
  }
});

// --- AUTO-SEED AUTHENTICATION ---
async function initializeAuth() {
  const adminExists = await prisma.admin.findUnique({ where: { role: 'admin' } });
  if (!adminExists) {
    await prisma.admin.create({ data: { role: 'admin', name: 'Raghul S', email: 'raghulmythrii@gmail.com', pin: '1234' }});
    await prisma.admin.create({ data: { role: 'kiosk', name: 'Kiosk Terminal', email: 'kiosk@local', pin: '0000' }});
    console.log('✅ Default Auth Credentials securely seeded in Database.');
  }
}
initializeAuth();

// --- 🚀 3. THE NEW AI CHATBOT ROUTE ---
app.post('/api/chat', async (req, res) => {
  try {
    const { message } = req.body;
    
    const response = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: message,
      config: {
        systemInstruction: "You are 'Digi', the friendly virtual receptionist for DigiEntry. You welcome visitors, know the facility Wi-Fi password is 'Welcome2026', and direct guests to the restrooms on the left. Be concise and professional."
      }
    });
    
    res.json({ text: response.text });
  } catch (error) {
    console.error("AI Error:", error);
    res.status(500).json({ error: 'Failed to communicate with AI' });
  }
});

// --- AUTHENTICATION ROUTES ---

// Login Validation
app.post('/api/login', async (req, res) => {
  const { mode, pin } = req.body;
  try {
    const user = await prisma.admin.findFirst({ where: { role: mode, pin: pin } });
    if (user) {
      res.json({ success: true, user });
    } else {
      res.status(401).json({ error: 'Invalid PIN code.' });
    }
  } catch (error) {
    res.status(500).json({ error: 'Server error during authentication.' });
  }
});

// Fetch Admin Profile
app.get('/api/admin', async (req, res) => {
  try {
    const admin = await prisma.admin.findUnique({ where: { role: 'admin' } });
    res.json(admin);
  } catch (error) {
    res.status(500).json({ error: 'Could not fetch profile.' });
  }
});

// Update Admin Profile
app.put('/api/admin/update', async (req, res) => {
  const { name, email, pin } = req.body;
  try {
    const updatedAdmin = await prisma.admin.update({
      where: { role: 'admin' },
      data: { name, email, pin }
    });
    res.json({ success: true, admin: updatedAdmin });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// 1. KIOSK: Relational Registration with STRICT Host Validation
app.post('/api/visits', async (req, res) => {
  const { 
    visitorName, mobile, email, address, company, 
    idProofType, idProofNumber, hostName, purpose, photo, checkInTime
  } = req.body;
  
  try {
    // 1. Find the host first
    let host = await prisma.employee.findFirst({ 
      where: { employeeName: { equals: hostName, mode: 'insensitive' } } 
    });

    if (!host) {
      return res.status(400).json({ error: "There is no employee with that name." });
    }

    // 2. Handle Visitor (Create or Update)
    const cleanEmail = email?.trim() === "" ? null : email;
    const cleanAddress = address?.trim() === "" ? null : address;
    const cleanCompany = company?.trim() === "" ? null : company;
    const cleanIdNumber = idProofNumber?.trim() === "" ? null : idProofNumber;

    let visitor = await prisma.visitor.findUnique({ where: { mobile: mobile } });

    if (!visitor) {
      visitor = await prisma.visitor.create({
        data: {
          visitorName, mobile, email: cleanEmail, address: cleanAddress, 
          company: cleanCompany, idProofType, idProofNumber: cleanIdNumber, photoUrl: photo
        }
      });
    } else {
      visitor = await prisma.visitor.update({
        where: { mobile: mobile },
        data: { 
          visitorName, email: cleanEmail, address: cleanAddress, 
          company: cleanCompany, idProofType, idProofNumber: cleanIdNumber, photoUrl: photo || visitor.photoUrl
        }
      });
    }

    // 3. Process the visitor-selected check-in time
    const today = new Date().toISOString().split('T')[0];
    const fullCheckInDate = checkInTime ? new Date(`${today}T${checkInTime}:00`) : new Date();

    // 4. Create the visit record once with all necessary data
    const newVisit = await prisma.visit.create({
      data: {
        purpose: purpose,
        visitorId: visitor.id,
        hostId: host.id,
        status: 'PENDING',
        checkIn: fullCheckInDate 
      }
    });
    
    res.json({ success: true, visit: newVisit });

  } catch (error) {
    if (error.code === 'P2002' && error.meta?.target?.includes('idProofNumber')) {
      return res.status(400).json({ 
        error: "This ID Proof Number is already registered in our system." 
      });
    }
    console.error("Registration Error:", error);
    res.status(500).json({ error: error.message }); 
  }
});

// 🚀 UPGRADED: APPROVAL ROUTE WITH EMAIL REJECTION LOGIC
app.post('/api/visits/status/:id', async (req, res) => {
  const { id } = req.params;
  const { action, visitorEmail, visitorName, reason } = req.body; 

  console.log(`\n--- APPROVING/REJECTING VISITOR ---`);
  
  try {
    const newStatus = action === 'approve' ? 'CHECKED IN' : 'REJECTED';
    const updateData = { status: newStatus };
    
    if (action === 'approve') {
      updateData.checkIn = new Date();
    }
    
    const updatedVisit = await prisma.visit.update({
      where: { id: parseInt(id) },
      data: updateData
    });

    if (visitorEmail) {
      const subject = action === 'approve' ? 'Visit Approved - DigiEntry' : 'Visit Rejected - DigiEntry';
      const text = action === 'approve'
        ? `Hello ${visitorName},\n\nYour visit has been approved. Welcome to the facility!\n\nBest regards,\nSecurity Team`
        : `Hello ${visitorName},\n\nWe regret to inform you that your visit request has been rejected.\nReason: ${reason || 'No reason provided.'}\n\nBest regards,\nSecurity Team`;

      await transporter.sendMail({
        from: 'raghulmythrii@gmail.com', 
        to: visitorEmail,
        subject: subject,
        text: text
      });
    }

    res.json({ success: true, visit: updatedVisit });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. DASHBOARD: Fetch all visits
app.get('/api/visits', async (req, res) => {
  try {
    const visits = await prisma.visit.findMany({
      orderBy: { checkIn: 'desc' },
      include: { visitor: true, host: true }
    });

    const formattedVisits = visits.map(v => ({
      id: v.id,
      visitorName: v.visitor.visitorName,
      email: v.visitor.email, 
      hostName: v.host.employeeName,
      purpose: v.purpose,
      checkIn: v.checkIn,
      checkOut: v.checkOut,
      status: v.status
    }));

    res.json(formattedVisits);
  } catch (error) {
    console.error("Dashboard Fetch Error:", error);
    res.status(500).json({ error: "Could not fetch visitors." });
  }
});

// 4. DASHBOARD: Check-out a visitor
app.put('/api/visits/:id/checkout', async (req, res) => {
  const visitId = parseInt(req.params.id);
  try {
    const updatedVisit = await prisma.visit.update({
      where: { id: visitId },
      data: { checkOut: new Date(), status: "Exited" } 
    });
    res.json({ success: true, visit: updatedVisit });
  } catch (error) {
    console.error("Check-out execution error:", error);
    res.status(500).json({ error: "Could not check out visitor." });
  }
});

// 5. HOST MGMT: Fetch all registered staff members
app.get('/api/employees', async (req, res) => {
  try {
    const staff = await prisma.employee.findMany({
      orderBy: { employeeName: 'asc' }
    });
    res.json(staff);
  } catch (error) {
    console.error("Staff Fetch Error:", error);
    res.status(500).json({ error: "Could not retrieve staff directory." });
  }
});

// 6. HOST MGMT: Add a new staff member to the system
app.post('/api/employees', async (req, res) => {
  const { employeeName, department, email, phone } = req.body;
  
  if (!employeeName || !department) {
    return res.status(400).json({ error: "Employee Name and Department are required fields." });
  }

  try {
    const newEmployee = await prisma.employee.create({
      data: {
        employeeName,
        department,
        email: email?.trim() === "" ? null : email,
        phone: phone?.trim() === "" ? null : phone
      }
    });
    res.json({ success: true, employee: newEmployee });
  } catch (error) {
    console.error("Staff Creation Error:", error);
    res.status(500).json({ error: error.message }); 
  }
});

// 7. HOST MGMT: Delete a staff member from the system
app.delete('/api/employees/:id', async (req, res) => {
  const employeeId = parseInt(req.params.id);
  
  try {
    await prisma.employee.delete({
      where: { id: employeeId }
    });
    res.json({ success: true });
  } catch (error) {
    console.error("Employee Deletion Error:", error);
    res.status(500).json({ error: "Could not delete employee. They might be tied to existing visit logs." });
  }
});

const PORT = 5000;
app.listen(PORT, () => {
  console.log(`V3 Relational Operations Server running on http://localhost:${PORT}`);
});