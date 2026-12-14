export type CategoryType =
  | 'venue'
  | 'makeup'
  | 'mehndi'
  | 'decorator'
  | 'band'
  | 'dj'
  | 'catering'
  | 'photo-video'
  | 'accommodation'
  | 'gifts'
  | 'invitations'
  | 'transport'
  | 'legal'
  | 'hospitality'
  | 'planning'
  | 'astro'
  | 'bridal-lehenga'
  | 'bridal-jewellery'
  | 'sherwani'
  | 'trousseau'
  | 'sfx'
  | 'security';

export interface Package {
  id: string;
  name: string;
  description: string;
  price: number;
  features: string[];
  isPopular?: boolean;
  isPerPlate?: boolean;
  image?: string;
  // PR 4: which category it is for, its unit, and what the couple should know before booking.
  categorySlug?: string;
  unit?: import('@/generated/prisma/enums').VendorPriceUnit | null;
  notIncluded?: string[];
  extraCharges?: string[];
  conditions?: string;
}

export interface Vendor {
  _id?: string;
  id: string;
  slug?: string;
  name: string;
  ownerName?: string;
  ownerPhone?: string;
  ownerEmail?: string;
  category: CategoryType;
  city: string;
  priceMin: number;
  priceMax: number;
  priceUnit?: import('@/generated/prisma/enums').VendorPriceUnit;
  rating: number;
  reviewCount: number;
  image: string;
  images?: string[];
  virtualTourVideo?: string;
  description: string;
  features: string[];
  packages: Package[];
  isFeatured?: boolean;
  address?: string;
  mapEmbedUrl?: string;
  mapLink?: string; // the business's own Google Maps link
  faqs?: { q: string; a: string }[];
  // Every category the listing is found under, primary first (vendor registration plan, PR 3).
  categories?: {
    slug: string;
    name: string;
    isPrimary: boolean;
    details?: { label: string; value: string }[]; // the category's answered public questions (PR 6)
    // PR 4: the category's price as customers read it ("₹850 per plate", "Contact for a customised quotation"), null = not given.
    price?: string | null;
    included?: string[];
    notIncluded?: string[];
    extraCharges?: string[];
    customQuotes?: boolean;
  }[];
}

export interface Category {
  _id?: string;
  id: CategoryType;
  slug?: string; // the URL name; from the database categories API (the id there is the database id)
  name: string;
  icon: string;
  description: string;
  vendorCount: number;
  image: string;
  isSpecial?: boolean;
}

export interface CartItem {
  vendor: Vendor;
  package: Package;
  quantity: number;
}

export interface Enquiry {
  _id?: string;
  id: string;
  vendorId: string;
  vendorName: string;
  vendorCategory: string;
  name: string;
  phone: string;
  email?: string;
  city: string;
  eventDate: string;
  guestCount?: string;
  eventType: string;
  message?: string;
  createdAt: string;
  status: 'new' | 'contacted' | 'closed';
}

export interface Consultation {
  _id?: string;
  id: string;
  name: string;
  phone: string;
  email: string;
  eventType: string;
  weddingDate: string;
  days: number;
  guestCount: number;
  foodPreference: string;
  services: string[];
  venueType: string;
  preferredTime?: string;
  message?: string;
  cartItems?: CartItem[];
  totalBudget?: number;
  budgetRange?: string;
  createdAt: string;
  status: 'new' | 'contacted' | 'closed';
}

export interface FilterParams {
  search?: string;
  city?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  sort?: 'rating' | 'price-asc' | 'price-desc' | 'reviews';
}
