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
  priceUnit?: 'PER_PLATE' | 'PACKAGE';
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
  faqs?: { q: string; a: string }[];
  // Every category the listing is found under, primary first (vendor registration plan, PR 3).
  categories?: { slug: string; name: string; isPrimary: boolean }[];
}

export interface Category {
  _id?: string;
  id: CategoryType;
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
