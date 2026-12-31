import type { Metadata } from 'next';
import Link from 'next/link';
import { SITE_URL } from '@/lib/site/siteUrl';

// Privacy Policy (28 Dec 2026). Every statement here describes what the code does today (or, for the ss_src cookie, what PR #360
// will do once merged). Nothing about retention periods, legal bases, security guarantees or other companies' practices is
// claimed beyond that.
//
// FOUNDER TO CONFIRM before this page goes live (none of these are stated on the page yet):
//  1. The legal name and registered address of the business that is responsible for this information.
//  2. Fixed retention periods (enquiries, bookings and payments, form rate-limit records, analytics, backups beyond 90 days).
//  3. A named grievance officer / contact person and a response time for privacy requests (India's DPDP Act 2023).
//  4. Whether Google Ads conversion measurement is switched on (NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_ID set on Vercel).
//  5. Whether to add "we do not sell your personal information" and "we share information when the law requires it".
//  6. The effective date below, and whether data location changes if hosting moves to AWS Mumbai.
//  7. Which contact details venues and vendors receive, and when (the page says "what they need", not which fields).
// A lawyer should review the full text before it is relied on.

const UPDATED = '28 December 2026';
const CONTACT = 'care@shaadishopping.com';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'How Shaadi Shopping collects, uses, shares and protects your information: enquiry and consultation forms, WhatsApp messages, Google Analytics and our own cookies, and the choices you have.',
  alternates: { canonical: `${SITE_URL}/privacy` },
  openGraph: { title: 'Privacy Policy | Shaadi Shopping', url: `${SITE_URL}/privacy`, type: 'website', locale: 'en_IN' },
};

const SECTIONS = [
  { id: 'what-you-give-us', title: 'Information you give us' },
  { id: 'collected-automatically', title: 'Information collected automatically' },
  { id: 'cookies', title: 'Cookies and browser storage' },
  { id: 'whatsapp', title: 'WhatsApp messages' },
  { id: 'how-we-use', title: 'How we use information' },
  { id: 'sharing', title: 'Who we share it with' },
  { id: 'storage', title: 'How information is stored and protected' },
  { id: 'choices', title: 'Your choices' },
  { id: 'changes', title: 'Changes to this policy' },
  { id: 'contact', title: 'Contact us' },
] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number]['id']; children: React.ReactNode }) {
  const title = SECTIONS.find((s) => s.id === id)!.title;
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-28 border-t border-[#C5A46D]/25 pt-8">
      <h2 id={`${id}-h`} className="font-playfair text-2xl text-[#2A1F1B] sm:text-[1.7rem]">
        {title}
      </h2>
      <div className="mt-4 space-y-4 text-[15px] leading-7 text-[#3A3330]">{children}</div>
    </section>
  );
}

const List = ({ children }: { children: React.ReactNode }) => <ul className="list-disc space-y-2 pl-5 marker:text-[#C5A46D]">{children}</ul>;
const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} className="font-medium text-[#8B1A4A] underline decoration-[#8B1A4A]/40 underline-offset-2 hover:decoration-[#8B1A4A]">
    {children}
  </a>
);
const Mail = () => <A href={`mailto:${CONTACT}`}>{CONTACT}</A>;

export default function PrivacyPage() {
  return (
    <div className="bg-[#FFFAF5]">
      <header className="border-b border-[#C5A46D]/20 bg-gradient-to-b from-[#FBF3E8] to-[#FFFAF5]">
        <div className="mx-auto max-w-3xl px-5 pb-10 pt-28 sm:px-8 sm:pt-32">
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.25em] text-[#8B6B2E]">Shaadi Shopping</p>
          <h1 className="mt-3 font-playfair text-4xl text-[#2A1F1B] sm:text-5xl">Privacy Policy</h1>
          <p className="mt-4 text-[15px] leading-7 text-[#3A3330]">
            This policy explains what information Shaadi Shopping collects when you use shaadishopping.com, how we use it, who we share it
            with and the choices you have. It covers our website, our enquiry and consultation forms, WhatsApp messages, and the signed-in
            areas for families (My Wedding) and for venues and vendors (Vivah OS).
          </p>
          <p className="mt-3 text-sm text-[#5A514C]">Last updated: {UPDATED}</p>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-12">
        <nav aria-label="On this page" className="rounded-2xl border border-[#C5A46D]/30 bg-white p-5 sm:p-6">
          <h2 className="text-[0.65rem] font-semibold uppercase tracking-[0.25em] text-[#8B6B2E]">On this page</h2>
          <ol className="mt-3 grid gap-x-6 gap-y-2 text-[15px] sm:grid-cols-2">
            {SECTIONS.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-[#2A1F1B] underline decoration-[#C5A46D]/50 underline-offset-2 hover:text-[#8B1A4A]">
                  {i + 1}. {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-10 space-y-10">
          <Section id="what-you-give-us">
            <p>We collect the information you choose to give us:</p>
            <List>
              <li>
                <strong>Quick enquiry and our pop-up:</strong> your mobile number, and if you tell us, your name, the event, a rough date, the
                number of guests and whether we may contact you on WhatsApp.
              </li>
              <li>
                <strong>Consultation request (Plan your wedding):</strong> your name, mobile number, email, city, the event, its date and number
                of days, number of guests, food preference, the services and type of venue you are looking for, your budget, a good time to
                call and any message you add.
              </li>
              <li>
                <strong>An enquiry on a venue or vendor page:</strong> your name, mobile number, email, city, event date, number of guests,
                type of event, your message, and which venue or vendor you asked about.
              </li>
              <li>
                <strong>Growth Partner registration:</strong> your name, mobile and WhatsApp numbers, email, city, how you describe your work,
                what you can refer, a note about your network, and your agreement to be contacted about the programme.
              </li>
              <li>
                <strong>Venue and vendor registration and Vivah OS:</strong> your business details, photos and documents you upload, and the
                enquiries, quotations, bookings and payments you record.
              </li>
              <li>
                <strong>My Wedding:</strong> the details you add about your event, such as functions, budget, checklist and your guest list
                (guest names, phone numbers and how many people are coming), and the replies your guests send through an invitation link.
                If you add your guests&apos; details, please make sure they are happy for you to share them with us.
              </li>
              <li>
                <strong>Reviews:</strong> the name you choose to show, your rating and your comment.
              </li>
            </List>
          </Section>

          <Section id="collected-automatically">
            <List>
              <li>
                <strong>Google Analytics.</strong> We use Google Analytics to understand how people use our website, for example which pages
                are visited, how visitors arrived, and the type of device and browser. Google Analytics sets its own cookies and sends this
                information to Google. We do not load Google Analytics on private quotation and proposal links, because those addresses
                contain a private link.
              </li>
              <li>
                <strong>Google Ads.</strong> When we run Google Ads, the same Google tag can record that a consultation request was sent, so we
                can see whether an advert led to it. It records that a request was sent, not what you wrote in it.
              </li>
              <li>
                <strong>Where your visit came from.</strong> Our own cookie, <code className="rounded bg-[#F3EBDD] px-1.5 py-0.5 text-[13px]">ss_src</code>,
                explained in the next section.
              </li>
              <li>
                <strong>Spam protection.</strong> When you send a consultation, enquiry or Growth Partner form, we record the network (IP)
                address it came from, so we can limit repeated requests from the same place.
              </li>
              <li>
                <strong>Error reports.</strong> If a page stops working in your browser, it sends us the page address and the technical
                details of the error so we can fix the problem. It does not read or send the forms on the page.
              </li>
            </List>
          </Section>

          <Section id="cookies">
            <h3 className="font-playfair text-lg text-[#2A1F1B]">Cookies we use to understand where visitors come from</h3>
            <p>
              When you visit shaadishopping.com, we store a small cookie called{' '}
              <code className="rounded bg-[#F3EBDD] px-1.5 py-0.5 text-[13px]">ss_src</code> on your device. It records how you first reached
              our website and how you most recently came back: for example, from a Google search, an Instagram post, a link from one of our
              partners, or by typing our address. It holds only the page you landed on, the website or campaign that sent you, and the date.
              It does not contain your name, phone number or any other personal details, and it is not shared with anyone.
            </p>
            <p>
              If you send us an enquiry, we save this information with your enquiry so we can understand which of our efforts help families
              find us. The cookie expires 90 days after your first visit and is not renewed by later visits. You can delete it or block
              cookies in your browser settings at any time; our website and enquiry forms work exactly the same without it.
            </p>
            <h3 className="pt-2 font-playfair text-lg text-[#2A1F1B]">Other cookies and browser storage</h3>
            <List>
              <li>
                <strong>Google Analytics cookies</strong>, set by Google as described above.
              </li>
              <li>
                <strong>Sign-in cookie.</strong> If you sign in to My Wedding or Vivah OS, a cookie keeps you signed in. It is needed for the
                signed-in areas to work.
              </li>
              <li>
                <strong>Browser storage.</strong> Your browser remembers your cart and whether you closed our pop-up. This stays in your
                browser until you send it to us as part of a request.
              </li>
            </List>
          </Section>

          <Section id="whatsapp">
            <List>
              <li>
                When you send a consultation request, we may send you a WhatsApp message confirming it, and our team receives a WhatsApp
                message with the details of your request. These messages are sent through the WhatsApp Business service provided by Meta.
              </li>
              <li>Our team may contact you on WhatsApp or by phone about your event and the enquiry you sent.</li>
              <li>If you sign in to My Wedding or Vivah OS with a mobile number, your sign-in code may be sent to you on WhatsApp.</li>
              <li>
                The WhatsApp buttons on our website open a chat with our team in WhatsApp. That conversation takes place in WhatsApp, and
                WhatsApp&apos;s own terms and privacy policy apply to it.
              </li>
              <li>
                If you use My Wedding to send invitations, they are sent from your own phone through WhatsApp; we create the message and the
                invitation link.
              </li>
            </List>
            <p>
              If you no longer want to hear from us on WhatsApp, tell us in the chat or write to <Mail />.
            </p>
          </Section>

          <Section id="how-we-use">
            <p>We use the information described above to:</p>
            <List>
              <li>reply to your enquiry and help plan your event;</li>
              <li>find venues and vendors that suit your event, and get their quotations;</li>
              <li>prepare quotations, invoices and payment links, and keep our records of bookings and payments;</li>
              <li>provide the signed-in areas: My Wedding for families, and Vivah OS for venues and vendors;</li>
              <li>run the Growth Partner Programme and contact partners about it;</li>
              <li>understand which of our efforts bring enquiries, and improve our website;</li>
              <li>fix problems, and protect our forms and accounts from spam and misuse.</li>
            </List>
          </Section>

          <Section id="sharing">
            <List>
              <li>
                <strong>Venues and vendors.</strong> When you send an enquiry about a venue or vendor, we pass it to that venue or vendor. When
                we plan your event with you, we share with the venues and vendors we approach the details they need to quote for and serve
                your event. They are separate businesses.
              </li>
              <li>
                <strong>Companies that run our website for us.</strong> We use other companies to provide parts of our service:
                <ul className="mt-2 list-[circle] space-y-1.5 pl-5">
                  <li>Vercel, which hosts our website;</li>
                  <li>Supabase, which hosts our database;</li>
                  <li>Cloudinary, which stores and delivers photos;</li>
                  <li>Google, for Google Analytics and Google Ads;</li>
                  <li>Meta, for WhatsApp Business messages;</li>
                  <li>GitHub, which stores our encrypted database backups.</li>
                </ul>
                Each of these companies handles information under its own terms and privacy policy. For Google, see{' '}
                <A href="https://policies.google.com/technologies/partner-sites">how Google uses information from sites that use its services</A>.
              </li>
            </List>
          </Section>

          <Section id="storage">
            <List>
              <li>Our website and database currently run on servers in Singapore.</li>
              <li>
                Inside Shaadi Shopping, team members see the information their role needs. Payment and money details in our system are
                limited to the people responsible for them.
              </li>
              <li>Private quotation, proposal and invitation pages can only be opened with their own private link.</li>
              <li>We back up our database every night. The backups are encrypted before they are stored.</li>
              <li>
                We keep your information for as long as we need it for the purposes in this policy, including our records of bookings and
                payments. If you would like us to delete information we no longer need, write to us (see Your choices).
              </li>
            </List>
            <p>
              We take these steps to protect your information, but no website or storage system can be completely secure, and we cannot
              promise that information will never be accessed without permission.
            </p>
          </Section>

          <Section id="choices">
            <List>
              <li>
                <strong>Cookies.</strong> You can delete or block cookies in your browser settings. Our website and forms work without the{' '}
                <code className="rounded bg-[#F3EBDD] px-1.5 py-0.5 text-[13px]">ss_src</code> cookie. Signing in needs the sign-in cookie.
              </li>
              <li>
                <strong>Google Analytics.</strong> Google offers a{' '}
                <A href="https://tools.google.com/dlpage/gaoptout">browser add-on to opt out of Google Analytics</A>.
              </li>
              <li>
                <strong>Your information.</strong> You can ask us what information we hold about you, and ask us to correct it or delete it,
                by writing to <Mail />.
              </li>
              <li>
                <strong>Messages.</strong> You can ask us at any time to stop contacting you on WhatsApp or by phone.
              </li>
            </List>
          </Section>

          <Section id="changes">
            <p>
              We will update this page when the way we handle information changes, and change the &ldquo;Last updated&rdquo; date at the
              top.
            </p>
          </Section>

          <Section id="contact">
            <p>
              For any question or request about your information, write to <Mail /> or call{' '}
              <A href="tel:+917646028228">+91 76460 28228</A>. Shaadi Shopping is based in Patna, Bihar.
            </p>
            <p className="text-sm text-[#5A514C]">
              You can also read <Link href="/about" className="text-[#8B1A4A] underline underline-offset-2">about us</Link>.
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}
