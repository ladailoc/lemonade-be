-- LEMONADE E-Commerce V4.1 Non-Destructive Schema Migration
-- Adds 9 new enums, 15 new tables, additive columns on orders & contact_messages,
-- relaxes chk_orders_total_bounds (>= 0), and safely backfills V2 orders.

-- 1. New Enums
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'ADMIN');
CREATE TYPE "DiscountType" AS ENUM ('PERCENT', 'FIXED', 'SHIPPING');
CREATE TYPE "CouponRedemptionStatus" AS ENUM ('RESERVED', 'REDEEMED', 'RELEASED');
CREATE TYPE "OrderHistoryActorType" AS ENUM ('CUSTOMER', 'ADMIN', 'SYSTEM', 'PAYMENT_VERIFIER');
CREATE TYPE "NotificationType" AS ENUM ('ORDER', 'PAYMENT', 'PROMOTION', 'CHAT');
CREATE TYPE "ContactMessageStatus" AS ENUM ('NEW', 'READ', 'PROCESSED');
CREATE TYPE "ConversationStatus" AS ENUM ('WAITING_SUPPORT', 'OPEN', 'RESOLVED', 'CLOSED');
CREATE TYPE "ChatSenderType" AS ENUM ('CUSTOMER', 'GUEST', 'ADMIN', 'SYSTEM', 'BOT');
CREATE TYPE "ChatParticipantRole" AS ENUM ('CUSTOMER_SIDE', 'ADMIN_SIDE');

-- 2. New Tables: users & user_addresses
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(160) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(100) NOT NULL,
    "phone_normalized" VARCHAR(15),
    "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER',
    "token_version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_users_token_version_positive" CHECK ("token_version" >= 1)
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_role_is_active_idx" ON "users"("role", "is_active");

CREATE TABLE "user_addresses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "recipient_name" VARCHAR(100) NOT NULL,
    "recipient_phone" VARCHAR(15) NOT NULL,
    "province" VARCHAR(100) NOT NULL,
    "address_detail" VARCHAR(255) NOT NULL,
    "label" VARCHAR(40) NOT NULL DEFAULT 'Nhà riêng',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_addresses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "user_addresses_user_id_created_at_idx" ON "user_addresses"("user_id", "created_at");
CREATE UNIQUE INDEX "uq_user_addresses_default" ON "user_addresses"("user_id") WHERE "is_default" = true;

-- 3. New Tables: product_recommendations, wishlist_items, product_reviews
CREATE TABLE "product_recommendations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "recommended_product_id" UUID NOT NULL,
    "recommendation_type" VARCHAR(40) NOT NULL DEFAULT 'COMPLEMENTARY',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "product_recommendations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_recommendations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "product_recommendations_recommended_product_id_fkey" FOREIGN KEY ("recommended_product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_product_recommendations_no_self" CHECK ("product_id" <> "recommended_product_id")
);

CREATE UNIQUE INDEX "product_recommendations_product_id_recommended_product_id_key" ON "product_recommendations"("product_id", "recommended_product_id");
CREATE INDEX "product_recommendations_product_id_is_active_sort_order_idx" ON "product_recommendations"("product_id", "is_active", "sort_order");

CREATE TABLE "wishlist_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "wishlist_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "wishlist_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "wishlist_items_user_id_product_id_key" ON "wishlist_items"("user_id", "product_id");
CREATE INDEX "wishlist_items_user_id_created_at_idx" ON "wishlist_items"("user_id", "created_at");

-- 4. New Table: coupons
CREATE TABLE "coupons" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(140) NOT NULL,
    "description" TEXT,
    "discount_type" "DiscountType" NOT NULL,
    "discount_value" INTEGER NOT NULL,
    "max_discount_amount" INTEGER,
    "min_order_amount" INTEGER NOT NULL DEFAULT 0,
    "usage_limit" INTEGER NOT NULL,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "per_user_limit" INTEGER NOT NULL DEFAULT 1,
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "member_only" BOOLEAN NOT NULL DEFAULT false,
    "first_order_only" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_coupons_discount_value_positive" CHECK ("discount_value" > 0),
    CONSTRAINT "chk_coupons_max_discount_positive" CHECK ("max_discount_amount" IS NULL OR "max_discount_amount" > 0),
    CONSTRAINT "chk_coupons_min_order_non_negative" CHECK ("min_order_amount" >= 0),
    CONSTRAINT "chk_coupons_usage_limit_positive" CHECK ("usage_limit" >= 1),
    CONSTRAINT "chk_coupons_used_count_bounds" CHECK ("used_count" >= 0 AND "used_count" <= "usage_limit"),
    CONSTRAINT "chk_coupons_per_user_limit_positive" CHECK ("per_user_limit" >= 1),
    CONSTRAINT "chk_coupons_date_window" CHECK ("expires_at" > "starts_at")
);

CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");
CREATE INDEX "coupons_is_active_is_public_starts_at_expires_at_idx" ON "coupons"("is_active", "is_public", "starts_at", "expires_at");

-- 5. Additive Columns & Non-Destructive Backfill on orders
ALTER TABLE "orders"
    ADD COLUMN "user_id" UUID,
    ADD COLUMN "coupon_id" UUID,
    ADD COLUMN "coupon_code_snapshot" VARCHAR(40),
    ADD COLUMN "coupon_type_snapshot" "DiscountType",
    ADD COLUMN "product_discount_amount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "shipping_discount_amount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "orders"
    ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "orders_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "chk_orders_product_discount_non_negative" CHECK ("product_discount_amount" >= 0),
    ADD CONSTRAINT "chk_orders_shipping_discount_non_negative" CHECK ("shipping_discount_amount" >= 0);

ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "chk_orders_total_bounds";
ALTER TABLE "orders" ADD CONSTRAINT "chk_orders_total_bounds" CHECK ("total_amount" >= 0 AND "total_amount" <= 100000000);

UPDATE "orders"
SET "product_discount_amount" = "discount_amount",
    "shipping_discount_amount" = 0
WHERE "product_discount_amount" = 0 AND "shipping_discount_amount" = 0;

CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at" DESC);

-- 6. New Tables referencing orders: product_reviews, coupon_redemptions, order_status_history
CREATE TABLE "product_reviews" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "order_id" UUID,
    "rating" INTEGER NOT NULL,
    "title" VARCHAR(120),
    "comment" TEXT NOT NULL,
    "is_verified_purchase" BOOLEAN NOT NULL DEFAULT false,
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "product_reviews_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_reviews_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "product_reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "product_reviews_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_product_reviews_rating_bounds" CHECK ("rating" >= 1 AND "rating" <= 5)
);

CREATE UNIQUE INDEX "product_reviews_product_id_user_id_key" ON "product_reviews"("product_id", "user_id");
CREATE INDEX "product_reviews_product_id_is_visible_created_at_idx" ON "product_reviews"("product_id", "is_visible", "created_at");

CREATE TABLE "coupon_redemptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "coupon_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "user_id" UUID,
    "status" "CouponRedemptionStatus" NOT NULL DEFAULT 'RESERVED',
    "discount_applied" INTEGER NOT NULL,
    "released_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "coupon_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_coupon_redemptions_discount_non_negative" CHECK ("discount_applied" >= 0)
);

CREATE UNIQUE INDEX "coupon_redemptions_order_id_coupon_id_key" ON "coupon_redemptions"("order_id", "coupon_id");
CREATE INDEX "coupon_redemptions_coupon_id_user_id_status_idx" ON "coupon_redemptions"("coupon_id", "user_id", "status");

CREATE TABLE "order_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "previous_status" "OrderStatus",
    "new_status" "OrderStatus" NOT NULL,
    "actor_type" "OrderHistoryActorType" NOT NULL,
    "actor_user_id" UUID,
    "event_key" VARCHAR(100) NOT NULL,
    "note" VARCHAR(255),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "order_status_history_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "order_status_history_order_id_event_key_key" ON "order_status_history"("order_id", "event_key");
CREATE INDEX "order_status_history_order_id_created_at_idx" ON "order_status_history"("order_id", "created_at");

-- 7. New Tables: notifications & admin_audit_logs
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "message" VARCHAR(400) NOT NULL,
    "reference_type" VARCHAR(40),
    "reference_id" VARCHAR(64),
    "action_url" VARCHAR(255),
    "event_key" VARCHAR(120) NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "notifications_user_id_event_key_key" ON "notifications"("user_id", "event_key");
CREATE INDEX "notifications_user_id_is_read_created_at_idx" ON "notifications"("user_id", "is_read", "created_at" DESC);

CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "admin_user_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(64) NOT NULL,
    "change_summary" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_audit_logs_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "admin_audit_logs_entity_type_entity_id_idx" ON "admin_audit_logs"("entity_type", "entity_id");
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at" DESC);

-- 8. New Tables: Hybrid Chat (conversations, messages, conversation_read_states, quick_replies, faq_items)
CREATE TABLE "conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_code" VARCHAR(24) NOT NULL,
    "user_id" UUID,
    "guest_token_hash" VARCHAR(64),
    "guest_token_expires_at" TIMESTAMPTZ,
    "guest_display_name" VARCHAR(80),
    "status" "ConversationStatus" NOT NULL DEFAULT 'WAITING_SUPPORT',
    "assigned_admin_id" UUID,
    "subject" VARCHAR(160) NOT NULL,
    "last_message_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "conversations_assigned_admin_id_fkey" FOREIGN KEY ("assigned_admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "conversations_conversation_code_key" ON "conversations"("conversation_code");
CREATE INDEX "conversations_user_id_last_message_at_idx" ON "conversations"("user_id", "last_message_at" DESC);
CREATE INDEX "conversations_status_last_message_at_idx" ON "conversations"("status", "last_message_at" DESC);
CREATE INDEX "conversations_assigned_admin_id_idx" ON "conversations"("assigned_admin_id");

CREATE TABLE "messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "sender_type" "ChatSenderType" NOT NULL,
    "sender_user_id" UUID,
    "content" TEXT NOT NULL,
    "client_message_id" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_messages_content_non_empty" CHECK (char_length(trim("content")) >= 1)
);

CREATE UNIQUE INDEX "messages_conversation_id_client_message_id_key" ON "messages"("conversation_id", "client_message_id");
CREATE INDEX "messages_conversation_id_created_at_id_idx" ON "messages"("conversation_id", "created_at", "id");

CREATE TABLE "conversation_read_states" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "participant_role" "ChatParticipantRole" NOT NULL,
    "last_read_message_id" UUID,
    "last_read_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "conversation_read_states_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "conversation_read_states_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "conversation_read_states_last_read_message_id_fkey" FOREIGN KEY ("last_read_message_id") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "conversation_read_states_conversation_id_participant_role_key" ON "conversation_read_states"("conversation_id", "participant_role");

CREATE TABLE "quick_replies" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" VARCHAR(100) NOT NULL,
    "content" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "quick_replies_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "quick_replies_is_active_sort_order_idx" ON "quick_replies"("is_active", "sort_order");

CREATE TABLE "faq_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "topic_key" VARCHAR(60) NOT NULL,
    "question" VARCHAR(200) NOT NULL,
    "answer" TEXT NOT NULL,
    "suggested_route" VARCHAR(120),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "faq_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "faq_items_topic_key_key" ON "faq_items"("topic_key");
CREATE INDEX "faq_items_is_active_sort_order_idx" ON "faq_items"("is_active", "sort_order");

-- 9. Additive Columns on contact_messages
ALTER TABLE "contact_messages"
    ADD COLUMN "status" "ContactMessageStatus" NOT NULL DEFAULT 'NEW',
    ADD COLUMN "read_at" TIMESTAMPTZ,
    ADD COLUMN "processed_at" TIMESTAMPTZ,
    ADD COLUMN "processed_by_admin_id" UUID;

ALTER TABLE "contact_messages"
    ADD CONSTRAINT "contact_messages_processed_by_admin_id_fkey" FOREIGN KEY ("processed_by_admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "contact_messages_status_created_at_idx" ON "contact_messages"("status", "created_at" DESC);
