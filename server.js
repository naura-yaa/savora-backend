const express = require('express');
const mysql = require('mysql2');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(cors());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const db = mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
});

db.connect((err) => {
    if (err) throw err;
    console.log("Database MySQL Terhubung!");
});

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/');
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ 
    storage: storage,
    limits: { fileSize: 2 * 1024 * 1024 }, // Maksimal 2MB
    fileFilter: (req, file, cb) => {
        const fileTypes = /jpeg|jpg|png/;
        const extname = fileTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = fileTypes.test(file.mimetype);
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error("Hanya boleh upload file gambar (JPG/PNG)!"));
        }
    }
});

const verifyToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    console.log(authHeader);
    
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ message: "Akses ditolak, token tidak ada!" });

    jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
        console.log(err);
        
        if (err) return res.status(403).json({ message: "Token tidak valid!" });
        req.user = user;
        next();
    });
};

const isAdmin = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ message: "Akses khusus Admin!" });
    }
    next();
};

app.post('/api/auth/register', async (req, res) => {
    const { nama, email, password, role } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const userRole = role || 'pelanggan';
        
        const query = "INSERT INTO users (nama, email, password, role) VALUES (?, ?, ?, ?)";
        db.query(query, [nama, email, hashedPassword, userRole], (err, result) => {
            if (err) return res.status(400).json({ message: "Email sudah terdaftar!" });
            res.status(201).json({ message: "Registrasi berhasil!" });
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    const query = "SELECT * FROM users WHERE email = ?";
    
    db.query(query, [email], async (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        if (results.length === 0) return res.status(404).json({ message: "User tidak ditemukan!" });

        const user = results[0];
        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) return res.status(401).json({ message: "Password salah!" });

        const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1d' });
        res.json({ message: "Login berhasil", token, role: user.role, nama: user.nama });
    });
});
app.get('/api/menus', (req, res) => {
    const query = `SELECT menus.*, categories.nama_kategori FROM menus 
                   JOIN categories ON menus.category_id = categories.id`;
    db.query(query, (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(results);
    });
});
app.post('/api/menus', verifyToken, isAdmin, upload.single('gambar'), (req, res) => {
    const { category_id, nama_menu, harga, deskripsi } = req.body;
    const gambar = req.file ? req.file.filename : null;

    const query = "INSERT INTO menus (category_id, nama_menu, harga, deskripsi, gambar) VALUES (?, ?, ?, ?, ?)";
    db.query(query, [category_id, nama_menu, harga, deskripsi, gambar], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.status(201).json({ message: "Menu berhasil ditambahkan!", menuId: result.insertId });
    });
});
app.put('/api/menus/:id', verifyToken, isAdmin, upload.single('gambar'), (req, res) => {
    const { id } = req.params;
    const { category_id, nama_menu, harga, deskripsi } = req.body;
    
    let query = "UPDATE menus SET category_id = ?, nama_menu = ?, harga = ?, deskripsi = ?";
    let params = [category_id, nama_menu, harga, deskripsi];

    if (req.file) {
        query += ", gambar = ?";
        params.push(req.file.filename);
    }
    query += " WHERE id = ?";
    params.push(id);

    db.query(query, params, (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "Menu berhasil diperbarui!" });
    });
});
app.delete('/api/menus/:id', verifyToken, isAdmin, (req, res) => {
    const { id } = req.params;
    const query = "DELETE FROM menus WHERE id = ?";
    db.query(query, [id], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "Menu berhasil dihapus!" });
    });
});

app.get('/api/categories', (req, res) => {
    const query = "SELECT * FROM categories";
    db.query(query, (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(results);
    });
});

// 2. POST: Menambahkan kategori baru (Bisa diproteksi isAdmin juga jika perlu)
app.post('/api/categories', verifyToken, isAdmin, (req, res) => {
    const { nama_kategori } = req.body;
    const query = "INSERT INTO categories (nama_kategori) VALUES (?)";
    
    db.query(query, [nama_kategori], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.status(201).json({ 
            message: "Kategori berhasil ditambahkan!", 
            categoryId: result.insertId 
        });
    });
});
app.put('/api/categories/:id', verifyToken, isAdmin, (req, res) => {
    const { id } = req.params;
    const { nama_kategori } = req.body;
    const query = "UPDATE categories SET nama_kategori = ? WHERE id = ?";
    
    db.query(query, [nama_kategori, id], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        if (result.affectedRows === 0) return res.status(404).json({ message: "Kategori tidak ditemukan" });
        res.json({ message: "Kategori berhasil diperbarui!" });
    });
});

app.delete('/api/categories/:id', verifyToken, isAdmin, (req, res) => {
    const { id } = req.params;
    const query = "DELETE FROM categories WHERE id = ?";
    
    db.query(query, [id], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        if (result.affectedRows === 0) return res.status(404).json({ message: "Kategori tidak ditemukan" });
        res.json({ message: "Kategori berhasil dihapus!" });
    });
});
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server Savora berjalan di port ${PORT}`);
});