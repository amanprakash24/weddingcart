-- Vendors can be archived (7 Dec 2026): a new value of VendorStatus. Additive only; no row changes.
ALTER TYPE "VendorStatus" ADD VALUE IF NOT EXISTS 'ARCHIVED';
