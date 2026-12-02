# مسار WhatsApp المركزي عبر Gupshup

## النطاق والقرار

- مزود WhatsApp النشط الوحيد في مسار الإرسال المركزي هو **Gupshup**.
- المسار المركزي هو `platform.notification_gateway` مع `platform.communication_intents` و`platform.notification_channel_deliveries`.
- لا يوجد مسار إرسال موازٍ عبر Meta Graph API.
- SMS غير مفعّل ومؤجل لمرحلة مستقلة.
- لا نعالج رسائل العملاء الواردة. نستقبل فقط Delivery Status Callbacks اللازمة لتحديث حالة الرسالة.

## مسار الإرسال

1. الإجراء التجاري يطبق سياسة الفعالية الخاصة بـ `messagePurpose`: `auto` أو `ask` أو `off`.
2. في `auto` يصبح الـIntent `ready` ويُدرج في التسليم تلقائيًا. في `ask` يختار المسؤول إرسال الآن أو لاحقًا أو إلغاء. في `off` لا يُنشأ Intent تشغيلي لهذا الحدث.
3. الرسالة المؤجلة يمكن إرسالها مباشرة لاحقًا عبر `send_now` دون إنشاء مسار أو نسخة ثانية.
4. `claim_external` يحجز تسليم WhatsApp الذي أصبح `ready` فقط.
5. `platform-notifications` يرسل قالب Gupshup المعتمد عبر `/wa/api/v1/template/msg`.
6. يُحفظ Gupshup `messageId` في سجل التسليم.
7. Webhook يسجل حالات `sent` و`delivered` و`read` و`failed` عبر `record_provider_receipt`.
8. إذا تعذر معرفة نتيجة طلب الإرسال، تصبح الحالة `submission_uncertain` ولا يعاد الإرسال تلقائيًا لتجنب التكرار.

## إعدادات Supabase Development

كل القيم التالية تحفظ كـ Edge Function Secrets، ولا تحفظ في المستودع:

- `GUPSHUP_API_KEY`: مفتاح API.
- `GUPSHUP_SOURCE_PHONE_NUMBER`: رقم WhatsApp Business بصيغة مصر الدولية، أرقام فقط أو مع رمز الدولة.
- `GUPSHUP_APP_NAME`: اسم التطبيق المسجل في Gupshup.
- `GUPSHUP_TEST_DESTINATION`: رقم الاختبار الذي يمكن تغييره دون تعديل الكود.
- `GUPSHUP_WEBHOOK_SECRET`: سر مصادقة Webhook.
- `GUPSHUP_TEMPLATE_MAP`: خريطة القوالب المعتمدة إلى أغراض الرسائل ومفاتيح بياناتها.
- `GUPSHUP_APP_ID`: اختياري للتحقق الإضافي من V3 callbacks.
- `GUPSHUP_ENABLED`: يظل `false` إلى أن تجهز القوالب المعتمدة وتكتمل اختبارات Development؛ لا تفعّله قبل ذلك.

### شكل خريطة القوالب

`GUPSHUP_TEMPLATE_MAP` عبارة عن JSON object، ومفتاح كل عنصر هو `messagePurpose` كما يصل من Communication Intent:

```json
{
  "invitation.manual": {
    "id": "<approved-gupshup-template-id>",
    "paramKeys": [
      "title",
      "body",
      {
        "key": "targetUrl",
        "prefix": "<exact-static-url-prefix-defined-in-approved-template>"
      }
    ],
    "media": {
      "type": "image",
      "key": "inviteImagePath",
      "bucket": "public-registration-invites"
    }
  }
}
```

- `id` هو Template ID الفعلي المعتمد من Gupshup.
- `paramKeys` ترتب قيم المتغيرات بنفس ترتيب ظهورها في القالب المعتمد. كل قيمة نصية تشير إلى مفتاح داخل `draftRenderData`.
- عند استخدام زر URL ديناميكي، يمكن استخدام `{ "key": "...", "prefix": "..." }` لإرسال الجزء المتغير فقط بعد التحقق من البادئة الثابتة للقالب.
- `media` اختياري ويستخدم فقط عندما يكون القالب معتمدًا برأس صورة أو فيديو أو مستند. يجب أن يكون مسار الملف داخل Storage وليس رابطًا حرًا من المستخدم.
- لا نضع Template IDs أو قيم أسرار حقيقية في Git.

## Webhook

يدعم المسار نوعي callbacks:

- V2: `message-event` مع `payload.gsId` و`payload.type`.
- V3: `entry[].changes[].value.statuses[]` مع `gs_id` و`status`.

تستخدم حالات V2/V3 معرّف Gupshup `gsId/gs_id` لربط الإشعار بسجل التسليم. هذا مهم خصوصًا لحالات الفشل غير المتزامنة؛ إذ قد يكون `id` هو WhatsApp Message ID وليس Gupshup ID.

يجب أن يصل سر المصادقة في الهيدر `x-gupshup-webhook-token`. في اشتراك Gupshup الذي يدعم حقول `meta`، يمرر الهيدر عبر إعدادات الاشتراك. نتحقق كذلك من اسم التطبيق في V2، ومن `GUPSHUP_APP_ID` في V3 إذا تم ضبطه.

لا تُسجل الرسالة كـDelivered لمجرد قبول Gupshup للطلب. تأكيد التسليم والقراءة يأتيان من callback منفصل. الأحداث غير المعروفة، ومنها connectivity checks، يتم إقرارها دون تشغيل منطق إرسال.

## حدود الاختبار

- عملية `gupshup_test` ترسل رسالة نصية اختبارية إلى `GUPSHUP_TEST_DESTINATION` للتحقق من اتصال API فقط.
- نجاح الاختبار النصي لا يثبت اعتماد القالب أو صحة معاملات القالب.
- لا يبدأ الإرسال التشغيلي إلا بعد اعتماد قوالب كل `messagePurpose` المطلوب، وضبط `GUPSHUP_TEMPLATE_MAP`، ثم تفعيل `GUPSHUP_ENABLED` في Development.
- لا يتم نقل أي شيء إلى `main` أو Production ضمن هذه المرحلة.


## سياسة الإرسال لكل فعالية

- الإعداد Canonical محفوظ في `platform.communication_event_policies.message_policy`.
- كل غرض رسالة يحدد `mode`: `auto` للإرسال التلقائي، `ask` لقرار المسؤول، أو `off` لتعطيل الرسالة.
- تغيير سياسة الدفعات لا يغيّر سياسة تعديل الحجز أو قرارات التسجيل؛ كل غرض مستقل.
- الدعوة اليدوية `invitation.manual` تظل فعلًا صريحًا من المسؤول ولا تعتمد على إرسال تلقائي ضمن واجهة الدعوة.
- مركز التواصل هو مكان المتابعة والإرسال اللاحق وحالات المزود، وليس مسار نقل موازٍ.
