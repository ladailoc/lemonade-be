import { getEnv } from './env';

export interface MemberDetail {
  order: number;
  name: string;
  role: string;
}

export const SITE_CONFIG = {
  brandName: 'LEMONADE.',
  tagline: 'YOUR EVERYDAY BEAUTY — A little glow, a lot of you.',
  groupName: 'Nhóm 4',
  members: [
    '1. Hà Thị Bảo (Nhóm trưởng)',
    '2. Võ Thị Ngọc Bích',
    '3. Nguyễn Vũ Hùng',
    '4. Đào Duy Thùy Hương',
    '5. Phạm Thị Mỹ Lệ',
    '6. Lê Thị Bích Ly',
    '7. Phạm Hải Phong',
    '8. Trần Đoàn Thục Quyên',
    '9. La Thanh Thảo',
    '10. Nguyễn Minh Thư',
    '11. Võ Thị Ánh Vy',
  ] as const,
  memberDetails: [
    { order: 1, name: 'Hà Thị Bảo', role: 'Nhóm trưởng' },
    { order: 2, name: 'Võ Thị Ngọc Bích', role: 'Thành viên' },
    { order: 3, name: 'Nguyễn Vũ Hùng', role: 'Thành viên' },
    { order: 4, name: 'Đào Duy Thùy Hương', role: 'Thành viên' },
    { order: 5, name: 'Phạm Thị Mỹ Lệ', role: 'Thành viên' },
    { order: 6, name: 'Lê Thị Bích Ly', role: 'Thành viên' },
    { order: 7, name: 'Phạm Hải Phong', role: 'Thành viên' },
    { order: 8, name: 'Trần Đoàn Thục Quyên', role: 'Thành viên' },
    { order: 9, name: 'La Thanh Thảo', role: 'Thành viên' },
    { order: 10, name: 'Nguyễn Minh Thư', role: 'Thành viên' },
    { order: 11, name: 'Võ Thị Ánh Vy', role: 'Thành viên' },
  ] satisfies MemberDetail[],
  course: 'Thương mại điện tử',
  lecturer: 'TS. Vũ Thị Nữ',
  email: 'hathibao2006@gmail.com',
  phone: '0355608016',
  disclaimer:
    'Website được xây dựng phục vụ mục đích học tập và thực hành môn học, không phải website thương mại chính thức của LEMONADE.',
  shippingFee: 30_000,
  freeShipThreshold: 500_000,
  limits: {
    maxLineQuantity: 20,
    maxOrderItems: 30,
    maxOrderAmount: 100_000_000,
    maxPageSize: 48,
    maxUserAddresses: 10,
  },
  payment: {
    attemptExpiryMinutes: 15,
    orderTokenTtlHours: 24,
    idempotencyTtlHours: 24,
    sandboxBanner: '[MÔI TRƯỜNG THỬ NGHIỆM - KHÔNG PHẢI GIAO DỊCH THẬT]',
  },
} as const;

export function getPublicSiteConfig() {
  const env = getEnv();
  return {
    brandName: SITE_CONFIG.brandName,
    tagline: SITE_CONFIG.tagline,
    groupInfo: {
      groupName: SITE_CONFIG.groupName,
      course: SITE_CONFIG.course,
      lecturer: SITE_CONFIG.lecturer,
      email: SITE_CONFIG.email,
      phone: SITE_CONFIG.phone,
      disclaimer: SITE_CONFIG.disclaimer,
      members: SITE_CONFIG.memberDetails,
    },
    shipping: {
      standardFee: SITE_CONFIG.shippingFee,
      freeShipThreshold: SITE_CONFIG.freeShipThreshold,
    },
    limits: {
      maxLineQuantity: SITE_CONFIG.limits.maxLineQuantity,
      maxOrderItems: SITE_CONFIG.limits.maxOrderItems,
      maxOrderAmount: SITE_CONFIG.limits.maxOrderAmount,
      maxPageSize: SITE_CONFIG.limits.maxPageSize,
      maxUserAddresses: SITE_CONFIG.limits.maxUserAddresses,
    },
    payment: {
      paymentMode: env.PAYMENT_MODE,
      simulatorEnabled: env.PAYMENT_MODE === 'SANDBOX' && env.ENABLE_PAYMENT_SIMULATOR,
      attemptExpiryMinutes: SITE_CONFIG.payment.attemptExpiryMinutes,
      sandboxBanner: SITE_CONFIG.payment.sandboxBanner,
    },
  };
}
