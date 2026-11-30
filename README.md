# KL4T Chatbot

เว็บแชตภาษาไทยที่ใช้ OpenRouter รองรับหลายโมเดล, streaming response, สมัครสมาชิก/เข้าสู่ระบบ, SQLite chat history และ UI ธีมดำ-แดง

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
