# KL4T Chatbot

เว็บแชตภาษาไทยที่ใช้ OpenRouter รองรับหลายโมเดล, streaming response, สมัครสมาชิก/เข้าสู่ระบบ, SQLite chat history และ UI ธีมดำ-แดง

## สไลด์นำเสนอ

ชุดสไลด์ 8 หน้าสรุปภาพรวมและสถาปัตยกรรมของระบบ พร้อมไฟล์ PowerPoint/PDF และภาพตัวอย่างรายหน้า

[![สไลด์ภาพรวมสถาปัตยกรรม KL4T Chatbot](./presentation/slides/slide-3.png)](./presentation/README.md)

เปิดดูสไลด์ทั้งหมดได้ที่ **[presentation/README.md](./presentation/README.md)**

## เริ่มใช้งาน

ต้องใช้ Node.js 22 ขึ้นไป เพราะใช้ `node:sqlite` แบบ built-in

```bash
cp .env.example .env
# ใส่ OPENROUTER_API_KEY ใน .env
node server.js
```

เปิด `http://localhost:3000/` แล้วปลดล็อกหน้าเว็บ จากนั้นสมัครสมาชิกหรือเข้าสู่ระบบ

## ตั้งค่าหลายโมเดล

แก้ `OPENROUTER_MODELS` เป็นรายการคั่นด้วย comma เช่น:

```env
OPENROUTER_MODELS=openai/gpt-4o-mini,openai/gpt-4.1-mini,openrouter/auto
```

ผู้ใช้เลือกโมเดลจาก dropdown ในกล่องแชตได้ โมเดลที่ระบุต้องมีในบัญชี OpenRouter

## จัดการ API key หลายตัว

ตั้งค่า `APP_ENCRYPTION_KEY` เป็น secret แบบสุ่มยาว แล้วเข้าสู่ระบบในหน้าเว็บ กด `ตั้งค่า` เพื่อเพิ่มหรือลบ key แต่ละตัว ระบบเก็บ key ด้วย AES-256-GCM ใน SQLite และแสดงใน UI เพียงชื่อกับ 4 ตัวท้ายเท่านั้น การส่งแชตจะใช้ key ที่เลือกจาก dropdown หรือใช้ environment key เมื่อไม่ได้เลือก

## ความปลอดภัย

- API key อยู่ที่ backend เท่านั้นและไม่อยู่ใน HTML หรือ Git
- API key ที่เพิ่มผ่าน UI ถูกเข้ารหัสด้วย AES-256-GCM และไม่ถูกส่งกลับแบบเต็มไปยัง browser
- รหัสผ่านเก็บด้วย Node.js `scrypt` ไม่เก็บ plaintext
- ประวัติแชตแยกตาม user ใน SQLite
- `.env` และ `data/` ถูก ignore โดย Git
- ใช้เฉพาะสไตล์ที่ปลอดภัยจาก `kl4t-prompt-ai_full` เช่น ภาษาไทย โทนกระชับ และชื่อแบรนด์ โดยไม่ใช้คำสั่งที่พยายามปิดการป้องกัน

## API หลัก

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/models`
- `GET /api/chats`
- `GET /api/chats/:id/messages`
- `POST /api/chats`
- `POST /api/chat/stream`

## Deployment Guide: ติดตั้งบนเซิร์ฟเวอร์จริง

ส่วนนี้ใช้สำหรับ Ubuntu 22.04/24.04 หรือ Linux distribution ที่มี systemd โดยแนะนำให้ใช้โดเมนและ HTTPS ก่อนเปิดให้ผู้ใช้งานจริง

### 1. ข้อกำหนดเบื้องต้น

- Node.js 22 ขึ้นไป
- Git
- OpenRouter API key
- โดเมนที่ชี้ A record มายัง IP ของเซิร์ฟเวอร์ หากต้องการเปิดใช้งานผ่านอินเทอร์เน็ต
- Reverse proxy เช่น Nginx หรือ Caddy สำหรับ HTTPS และการส่งต่อ SSE

ตรวจสอบเวอร์ชัน:

```bash
node --version
git --version
```

### 2. ดาวน์โหลดโปรเจกต์

```bash
sudo mkdir -p /opt/kl4t-chatbot
sudo chown -R "$USER":"$USER" /opt/kl4t-chatbot
git clone https://github.com/Kolwat-97z/chat-bot.git /opt/kl4t-chatbot
cd /opt/kl4t-chatbot
```

โปรเจกต์นี้ใช้เฉพาะ Node.js built-in modules จึงไม่ต้องรัน `npm install` แต่ควรรัน syntax check ก่อน:

```bash
node --check server.js
```

### 3. ตั้งค่า environment และ secret

สร้างไฟล์ `.env` จากตัวอย่าง:

```bash
cp .env.example .env
nano .env
```

ตัวอย่างค่าที่ควรตั้งบน production:

```env
PORT=3000
HOST=127.0.0.1
DB_FILE=/var/lib/kl4t-chatbot/app.sqlite
OPENROUTER_API_KEY=ใส่คีย์ OpenRouter ของคุณ
LLM_API_URL=https://openrouter.ai/api/v1/chat/completions
OPENROUTER_MODELS=openai/gpt-4o-mini,openai/gpt-4.1-mini,openrouter/auto
APP_ENCRYPTION_KEY=สุ่มค่าแบบยาวและห้ามเปลี่ยนหลังเริ่มเก็บคีย์
APP_URL=https://chat.example.com
APP_NAME=KL4T Chatbot
```

สร้าง secret แบบสุ่มที่ปลอดภัย:

```bash
openssl rand -hex 32
```

ห้าม commit ไฟล์ `.env` หรือส่ง `OPENROUTER_API_KEY` ให้ frontend โดยตรง หากเปลี่ยน `APP_ENCRYPTION_KEY` หลังมี API key ในระบบ จะไม่สามารถถอดรหัส key เดิมได้

### 4. เตรียมโฟลเดอร์ข้อมูล SQLite

```bash
sudo mkdir -p /var/lib/kl4t-chatbot
sudo chown -R "$USER":"$USER" /var/lib/kl4t-chatbot
chmod 700 /var/lib/kl4t-chatbot
```

### 5. ทดสอบรันด้วยมือ

```bash
set -a
. ./.env
set +a
node server.js
```

เปิดอีก terminal แล้วตรวจ health endpoint:

```bash
curl http://127.0.0.1:3000/api/health
```

ควรได้ JSON ที่มี `"ok":true` จากนั้นกด `Ctrl+C` เพื่อหยุดก่อนสร้าง service

### 6. รันเป็น systemd service

สร้าง service file:

```bash
sudo nano /etc/systemd/system/kl4t-chatbot.service
```

ใส่เนื้อหา:

```ini
[Unit]
Description=KL4T Chatbot
After=network.target

[Service]
Type=simple
User=kl4t
Group=kl4t
WorkingDirectory=/opt/kl4t-chatbot
EnvironmentFile=/opt/kl4t-chatbot/.env
ExecStart=/usr/bin/node /opt/kl4t-chatbot/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/kl4t-chatbot

[Install]
WantedBy=multi-user.target
```

ก่อนเปิด service ให้สร้าง user และปรับสิทธิ์:

```bash
sudo useradd --system --home /opt/kl4t-chatbot --shell /usr/sbin/nologin kl4t || true
sudo chown -R kl4t:kl4t /opt/kl4t-chatbot /var/lib/kl4t-chatbot
sudo chmod 600 /opt/kl4t-chatbot/.env
sudo systemctl daemon-reload
sudo systemctl enable --now kl4t-chatbot
sudo systemctl status kl4t-chatbot
```

ดู log:

```bash
sudo journalctl -u kl4t-chatbot -f
```

### 7. ตั้งค่า Nginx reverse proxy และ SSE

ติดตั้ง Nginx:

```bash
sudo apt update
sudo apt install -y nginx
```

สร้าง `/etc/nginx/sites-available/kl4t-chatbot`:

```nginx
server {
    listen 80;
    server_name chat.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 120s;
    }
}
```

เปิดใช้งานและตรวจ config:

```bash
sudo ln -s /etc/nginx/sites-available/kl4t-chatbot /etc/nginx/sites-enabled/kl4t-chatbot
sudo nginx -t
sudo systemctl reload nginx
```

`proxy_buffering off` และ `proxy_read_timeout` สำคัญต่อการแสดงคำตอบ Chatbot แบบ Streaming/SSE

### 8. เปิด HTTPS ด้วย Certbot

ตรวจให้ DNS ของ `chat.example.com` ชี้มายังเซิร์ฟเวอร์แล้ว จากนั้น:

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d chat.example.com
sudo certbot renew --dry-run
```

หลังได้ HTTPS แล้วให้เปลี่ยน `APP_URL` ใน `.env` เป็น URL จริง และ restart service:

```bash
sudo systemctl restart kl4t-chatbot
```

### 9. ตรวจสอบหลัง deploy

```bash
curl -fsS https://chat.example.com/api/health
curl -fsS https://chat.example.com/api/models
```

ทดสอบใน browser:

1. ปลดล็อกหน้าเว็บ
2. สมัครสมาชิกด้วยอีเมลทดสอบ
3. เข้าหน้า `ตั้งค่า` และตรวจว่า encryption พร้อมใช้งาน
4. เพิ่ม API key แล้วตรวจว่าหน้าเว็บแสดงเพียง `••••` กับ 4 ตัวท้าย
5. เลือกโมเดลและส่งข้อความ
6. ตรวจว่าคำตอบแสดงแบบ Streaming
7. ออกจากระบบและเข้าสู่ระบบใหม่เพื่อตรวจประวัติแชต

### 10. สำรองและกู้คืน SQLite

หยุด service ก่อนสำรองเพื่อให้ไฟล์อยู่ในสถานะปลอดภัย:

```bash
sudo systemctl stop kl4t-chatbot
sudo install -d -m 700 /var/backups/kl4t-chatbot
sudo cp /var/lib/kl4t-chatbot/app.sqlite "/var/backups/kl4t-chatbot/app-$(date +%F-%H%M%S).sqlite"
sudo systemctl start kl4t-chatbot
```

เก็บ backup ไว้นอกเซิร์ฟเวอร์ด้วย และทดสอบการกู้คืนเป็นระยะ ห้ามเปิดเผยไฟล์ SQLite เพราะมีข้อมูลบัญชี ประวัติแชต และ API key ที่เข้ารหัสอยู่

### 11. แนวทางความปลอดภัย production

- ใช้ HTTPS เท่านั้นและตั้ง `HOST=127.0.0.1` เมื่อมี Nginx อยู่หน้าแอป
- ตั้ง `APP_ENCRYPTION_KEY` จาก secret manager หรือไฟล์ที่ permission เป็น `600`
- ห้าม commit `.env`, `data/`, SQLite หรือ log ที่มีข้อมูลผู้ใช้
- จำกัดสิทธิ์ SSH และเปิด firewall เฉพาะ port 22, 80 และ 443
- ใช้ API key แยกตามงานและลบ key ที่ไม่ใช้แล้วจากหน้า `ตั้งค่า`
- ตั้ง rate limit ที่ reverse proxy เพิ่มเติมเมื่อเปิดให้คนทั่วไปใช้
- ตรวจ `journalctl` และค่าใช้จ่าย OpenRouter เป็นประจำ
- เปลี่ยนรหัสผ่านหรือ rotate key เมื่อสงสัยว่ามีการรั่วไหล

### 12. Docker (ทางเลือก)

ถ้าใช้ Docker ให้ mount โฟลเดอร์ข้อมูลเพื่อไม่ให้ SQLite หายเมื่อสร้าง container ใหม่:

```bash
docker build -t kl4t-chatbot .
docker run -d --name kl4t-chatbot \
  --restart unless-stopped \
  --env-file .env \
  -p 127.0.0.1:3000:3000 \
  -v /var/lib/kl4t-chatbot:/app/data \
  kl4t-chatbot
```

วาง Nginx ไว้หน้า container และใช้ขั้นตอน HTTPS/health check เช่นเดียวกับการรันด้วย systemd
