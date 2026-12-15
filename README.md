# 🤖 Vision-Based Robotic Hand
### نظام ذكي لاكتشاف حركات اليد باستخدام Computer Vision وArtificial Intelligence

مشروع يجمع بين **Computer Vision وAI وEmbedded Systems** لاكتشاف حركات أصابع اليد البشرية وتصنيف كل إصبع إلى مفتوح أو مغلق، ثم إرسال النتائج لاسلكيًا إلى لوحة تحكم محلية باستخدام ESP32-S3.

يستخدم المشروع كاميرا ESP32-CAM لالتقاط صور اليد، بينما تتم معالجة الصور وتشغيل نموذج **MediaPipe Hand Landmarker** داخل متصفح الهاتف، دون الحاجة إلى Cloud أو اتصال دائم بالإنترنت.

---

## 📌 محتويات المشروع

- [Project Overview](#-project-overview)
- [Main Features](#-main-features)
- [Hardware Components](#-hardware-components)
- [Software Technologies](#-software-technologies)
- [System Architecture](#-system-architecture)
- [How It Works](#-how-it-works)
- [Installation and Setup](#-installation-and-setup)
- [Using the Dashboard](#-using-the-dashboard)
- [Finger Classification](#-finger-classification)
- [API Communication](#-api-communication)
- [Troubleshooting](#-troubleshooting)
- [Finger Calibration](#-finger-calibration)
- [Project Structure](#-project-structure)
- [Current Limitations](#-current-limitations)
- [Future Improvements](#-future-improvements)

---

## 💡 Project Overview

الفكرة الأساسية هي بناء نظام يستطيع رؤية اليد البشرية وفهم وضع أصابعها الخمسة، بحيث يحدد ما إذا كان كل إصبع مفتوحًا أو مغلقًا.

يعتمد النظام على:
- **ESP32-CAM:** التقاط صور اليد.
- **ESP32-S3:** إنشاء شبكة Wi-Fi واستضافة لوحة التحكم واستقبال البيانات.
- **Smartphone:** تشغيل خوارزميات تتبع اليد وتصنيف الأصابع داخل المتصفح.

يمثل المشروع خطوة أولى نحو تطوير يد روبوتية قادرة على تقليد حركات اليد البشرية.

## ✨ Main Features

- اكتشاف اليد البشرية باستخدام Computer Vision.
- تتبع 21 نقطة رئيسية (Hand Landmarks).
- تصنيف الأصابع الخمسة بشكل منفصل.
- عرض صورة الكاميرا ونتائج التتبع مباشرة على الهاتف.
- إرسال حالات الأصابع لاسلكيًا إلى ESP32-S3.
- لوحة تحكم محلية تعمل دون Cloud Services.
- ثلاثة أوضاع لمعالجة الصور: Low وBalanced وDetail.
- إمكانية معايرة خوارزمية تصنيف الأصابع.

## 🔧 Hardware Components

| Component | Function |
|---|---|
| ESP32-S3 N16R8 | Wi-Fi Access Point and Web Server |
| AI Thinker ESP32-CAM | Image Acquisition |
| OV2640 Camera | Capturing Hand Images |
| Smartphone | Running the Dashboard and MediaPipe |
| Wi-Fi | Wireless Communication |

## 💻 Software Technologies

| Technology | Usage |
|---|---|
| Arduino IDE | ESP32 Firmware Development |
| C++ | Embedded Programming |
| HTML | Dashboard Structure |
| CSS | Dashboard Design |
| JavaScript | Image Processing and Application Logic |
| MediaPipe Tasks Vision | Hand Landmark Detection |
| WebAssembly (WASM) | Running MediaPipe Locally |
| LittleFS | Storing Dashboard Files |
| HTTP / JSON | Data Communication |

## 🏗️ System Architecture

يتكون النظام من ثلاثة أجزاء رئيسية تعمل معًا:

1. **ESP32-CAM:** تلتقط صور اليد وترسلها عبر Wi-Fi.
2. **Smartphone Dashboard:** تستقبل الصور وتشغل MediaPipe وتصنف حالات الأصابع.
3. **ESP32-S3:** تستضيف لوحة التحكم وتستقبل آخر حالات الأصابع وتخزنها.

### Data Flow

```mermaid
flowchart TD
    A["Human Hand"] --> B["ESP32-CAM + OV2640"]
    B -->|"JPEG over Wi-Fi"| C["Smartphone Dashboard"]
    C --> D["MediaPipe Hand Landmarker"]
    D --> E["Finger Classification"]
    E -->|"POST /finger-states"| F["ESP32-S3"]
    F --> G["Validate and Store Finger States"]
    G --> H["Dashboard Status"]
```

## ⚙️ How It Works

### 1. Image Acquisition
تلتقط كاميرا OV2640 صور اليد بصيغة JPEG بدقة QVGA (320×240).

### 2. Wireless Communication
تتصل ESP32-CAM بشبكة Wi-Fi التي ينشئها ESP32-S3، وتوفر الصور من خلال `/capture`.

### 3. Hand Tracking
يستقبل متصفح الهاتف الصور ويستخدم MediaPipe لاكتشاف 21 نقطة رئيسية على اليد.

### 4. Finger Classification
يحلل JavaScript مواقع النقاط لتحديد ما إذا كان كل إصبع مفتوحًا أو مغلقًا.

### 5. Data Transmission
يرسل المتصفح النتائج إلى ESP32-S3 باستخدام HTTP POST بصيغة JSON.

### 6. State Storage
يتحقق ESP32-S3 من صحة البيانات ويخزن آخر حالة للأصابع في RAM.

---

## 🚀 Installation and Setup

### Requirements

- ESP32-S3 N16R8 Board.
- AI Thinker ESP32-CAM with OV2640.
- Arduino IDE.
- ESP32 Board Package.
- LittleFS Upload Tool.
- Smartphone with a compatible browser.

### Step 1: Configure ESP32-S3

1. افتح مشروع `ESP32-S3/Main/Main.ino` باستخدام Arduino IDE.
2. تأكد من إعدادات البوردة:
   - Board: ESP32S3 Dev Module
   - Flash Size: 16MB
   - PSRAM: OPI PSRAM
3. راجع إعدادات الشبكة داخل الكود.
4. ارفع Firmware إلى ESP32-S3.

### Step 2: Upload LittleFS Files

1. افتح مجلد `ESP32-S3/Main/data/`.
2. تأكد من وجود ملفات Dashboard وMediaPipe وملف النموذج.
3. استخدم أداة `arduino-littlefs-upload` لرفع محتويات مجلد `data` إلى ESP32-S3.
4. لا ترفع مجلد `tools` إلى LittleFS.

**Important:** يجب أن تتوافق إعدادات Partition Scheme مع ملف `partitions.csv` الموجود في المشروع.

### Step 3: Configure ESP32-CAM

1. افتح `ESP32-CAM/ESP32_CAM_Firmware.ino`.
2. اختر Board: AI Thinker ESP32-CAM.
3. راجع إعدادات Wi-Fi وعنوان IP الثابت.
4. ارفع Firmware إلى ESP32-CAM.

### Step 4: Connect the Devices

1. شغّل ESP32-S3.
2. شغّل ESP32-CAM.
3. تأكد من اتصال الكاميرا بشبكة ESP32-S3.
4. اتصل من الهاتف بشبكة `RoboticHand-S3`.

> **Wi-Fi credentials:** استخدم اسم الشبكة وكلمة المرور المحددين داخل Firmware. لا تنشر كلمة المرور الحقيقية في مستودع GitHub عام.

---

## 📱 Using the Dashboard

بعد الاتصال بشبكة ESP32-S3:

1. افتح Safari على iPhone أو Chrome على Android.
2. انتقل إلى:

   `http://192.168.4.1`

3. انتظر حتى تظهر حالة الاتصال ONLINE وصورة الكاميرا.
4. اضغط **Start Tracking**.
5. ستظهر نقاط تتبع اليد وحالة كل إصبع.

### Processing Modes

| Mode | Resolution | Polling Interval |
|---|---:|---:|
| Low | 192×144 | 240 ms |
| Balanced | 256×192 | 160 ms |
| Detail | 320×240 | 120 ms |

- **Low:** مناسب للأجهزة الأبطأ أو عند ارتفاع حرارة الهاتف.
- **Balanced:** الوضع الافتراضي للاستخدام العادي.
- **Detail:** مناسب عندما تكون اليد صغيرة أو بعيدة عن الكاميرا.

قد يختلف معدل الإطارات الفعلي حسب أداء الهاتف وسرعة اتصال Wi-Fi.

### iPhone Support

يُفضل فتح اللوحة باستخدام Safari الكامل.

يمكن إضافة اختصار إلى الشاشة الرئيسية من خلال:

**Share → Add to Home Screen**

يتطلب هذا الإصدار دعم WebAssembly SIMD، ويحتاج Safari على iPhone إلى iOS 16.4 أو أحدث.

---

## 🖐️ Finger Classification

يعتمد النظام على 21 Hand Landmarks التي يكتشفها MediaPipe.

يقوم ملف `hand-classifier.js` بتحليل مواقع النقاط لتحديد حالة كل إصبع:

- الأصابع الأربعة: تعتمد على الاستقامة والاتجاه بالنسبة إلى راحة اليد.
- الإبهام: يعتمد على المسافة والانتشار بالنسبة إلى أجزاء اليد الأخرى.

### Classification Logic

يستخدم النظام قيمتين أساسيتين:

| Parameter | Default Value | Meaning |
|---|---:|---|
| openAt | 0.62 | Threshold for OPEN |
| closeAt | 0.38 | Threshold for CLOSED |

توجد منطقة بين العتبتين لتقليل التغير السريع بين الحالتين، ويستخدم النظام **Temporal Smoothing and Hysteresis** لتحسين استقرار النتائج.

ترتيب الأصابع:

```text
[thumb, index, middle, ring, pinky]
```

- `1` = Open
- `0` = Closed

---

## 🔄 API Communication

يتبادل النظام البيانات باستخدام HTTP Endpoints.

### ESP32-S3 Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | Dashboard |
| GET | `/index.html` | Main Dashboard Page |
| GET | `/status` | System Status |
| POST | `/finger-states` | Receive Finger States |
| GET | `/finger-states` | Get Latest Finger States |

### ESP32-CAM Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/status` | Camera Status |
| GET | `/capture` | Capture JPEG Image |

### Example JSON Request

```json
{
  "hand": true,
  "fingers": [1, 1, 1, 1, 1]
}
```

يقوم ESP32-S3 بالتحقق من وجود خمس قيم ثنائية صحيحة، ثم يخزن أحدث البيانات في RAM.

---

## 🛠️ Troubleshooting

### 1. Dashboard Stuck on CONNECTING

افتح:

`http://192.168.4.1/status`

وتأكد من استجابة ESP32-S3.

### 2. Camera Not Connected

افتح:

`http://192.168.4.2/status`

يجب أن تظهر حالة الكاميرا `ready` وعنوانها `192.168.4.2`.

### 3. Camera Image Not Available

افتح:

`http://192.168.4.2/capture`

يجب أن تحصل على صورة JPEG واحدة.

### 4. MediaPipe Not Loading

تحقق من الملفات التالية:

- `hand-tracking.js`
- `hand-classifier.js`
- `lib/vision_bundle.mjs`
- `models/hand_landmarker.task`

وتأكد من رفع ملفات LittleFS كاملة ومن توافق إصدار المتصفح مع متطلبات WebAssembly SIMD.

### 5. Missing Assets

يمكن اختبار تحميل الملفات مباشرة من المتصفح، مثل:

```text
http://192.168.4.1/hand-classifier.js
http://192.168.4.1/app.js
http://192.168.4.1/models/hand_landmarker.task
```

يجب أن يعرض كل رابط الملف الصحيح، وليس صفحة HTML أو رسالة خطأ.

---

## 🎯 Finger Calibration

للحصول على نتائج أفضل:

1. افتح اليد أمام الكاميرا وثبتها لمدة ثانيتين.
2. سجل درجات الأصابع الظاهرة في Dashboard.
3. كرر الاختبار مع قبضة مغلقة.
4. اختبر كل إصبع منفردًا.
5. عدّل العتبات في `hand-classifier.js` عند الحاجة.

**ملاحظات مهمة:**
- النسبة المعروضة هي درجة امتداد الإصبع، وليست احتمالًا إحصائيًا.
- غيّر قيمة واحدة في كل مرة.
- يفضل تعديل العتبات بمقدار صغير مثل 0.03 إلى 0.05.
- لا يمكن تحديد قيم معايرة نهائية دون اختبار اليد الحقيقية.

---

## 📂 Project Structure

```text
Robotic-Hand/
│
├── ESP32-S3/
│   └── Main/
│       ├── Main.ino
│       ├── partitions.csv
│       │
│       └── data/
│           ├── index.html
│           ├── style.css
│           ├── app.js
│           ├── hand-tracking.js
│           ├── hand-classifier.js
│           │
│           ├── lib/
│           │   └── MediaPipe Assets
│           │
│           └── models/
│               └── hand_landmarker.task
│
├── ESP32-CAM/
│   └── ESP32_CAM_Firmware.ino
│
├── tools/
│   └── Testing and Development Tools
│
└── README.md
```

---

## ⚠️ Current Limitations

- معالجة الصور وتشغيل MediaPipe يتمان على الهاتف، وليس مباشرة على ESP32-S3.
- يعتمد النظام على جودة الإضاءة والمسافة وزاوية اليد أمام الكاميرا.
- قد يختلف الأداء حسب إمكانيات الهاتف وجودة الاتصال اللاسلكي.
- ESP32-S3 يستقبل حالات الأصابع ويخزنها، لكنه لا يتحكم حاليًا في Servo Motors.
- لم يتم تفعيل الحركة الميكانيكية لليد الروبوتية في هذه النسخة.

## 🔮 Future Improvements

- تفعيل Servo Motors للتحكم في حركة الأصابع.
- تحسين دقة تصنيف الأصابع في ظروف الإضاءة المختلفة.
- تحسين سرعة معالجة الصور وتقليل زمن الاستجابة.
- إضافة أنماط تحكم أكثر تطورًا.
- تطوير النظام لاستخدامات Assistive Technology وRehabilitation.

---

## 👥 Project Team

**Project:** Vision-Based Robotic Hand

**Field:** Computer Vision & Robotics

**Main Technologies:** ESP32-CAM, ESP32-S3, MediaPipe, JavaScript, Wi-Fi

---

## 📜 License

يمكن إضافة نوع الترخيص المناسب للمشروع هنا قبل نشره أو السماح للآخرين باستخدام الكود.
