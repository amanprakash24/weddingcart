import { MessageCircle, Phone } from 'lucide-react';

// Shown when a service has no listings yet (and the visitor has not filtered anything out). It says so plainly and offers our
// Wedding Expert through the same WhatsApp number and phone line as the rest of the site — no vendors, prices or availability
// are implied. `data-expert-cta` tells the floating "Wedding Expert Available" pill to step aside while this is on screen.
export const EXPERT_PHONE = '917646028228';

export function expertWhatsAppHref(service: string, city?: string) {
  const text = `Hi! I'm looking for ${service} for my wedding${city ? ` in ${city}` : ''}. Can Shaadi Shopping help?`;
  return `https://wa.me/${EXPERT_PHONE}?text=${encodeURIComponent(text)}`;
}

export default function ExpertHelpEmptyState({ service, city }: { service: string; city?: string }) {
  return (
    <div data-expert-cta className="mx-auto max-w-md text-center py-14 sm:py-20 px-2">
      <h2 className="text-gray-800 font-semibold text-xl font-playfair mb-2">Looking for {service} for your wedding?</h2>
      <p className="text-gray-500 text-sm sm:text-base mb-7">
        Shaadi Shopping can help you find the right option. Talk to our Wedding Expert.
      </p>
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
        <a
          href={expertWhatsAppHref(service, city)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-12 items-center justify-center gap-2 px-6 rounded-full text-white text-sm font-semibold"
          style={{ background: '#25D366' }}
        >
          <MessageCircle className="w-4 h-4" /> WhatsApp our Wedding Expert
        </a>
        <a
          href={`tel:+${EXPERT_PHONE}`}
          className="inline-flex min-h-12 items-center justify-center gap-2 px-6 rounded-full border border-gray-300 text-gray-700 text-sm font-semibold hover:border-gray-400"
        >
          <Phone className="w-4 h-4" /> Call +91 76460 28228
        </a>
      </div>
    </div>
  );
}
