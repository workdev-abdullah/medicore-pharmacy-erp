# MEDICORE — Retail POS Counter Workflow (Locked Specification)

1. **Two Required Customer Fields Only**: `Customer Name*` and `Mobile Number*` (supports Indian formats including `+91`; explicitly NON-UNIQUE so family members sharing a mobile number remain distinct customer records and are never auto-merged).
2. **No Unnecessary Personal/Medical Fields**: Age, DOB, gender, email, home address, diagnosis, medical history, weight, and allergies are NEVER mandatory in ordinary retail checkout.
3. **Purchase Basis Selection**:
   - **Self-purchase — No prescription presented**: Allowed ONLY for products permitted without prescription under effective-date CDSCO regulatory rules. Never invents a doctor. Blocks checkout if any Rx-required medicine is in the cart.
   - **Prescription Provided**: Links a Registered Pharmacist-approved prescription (uploaded privately with OCR pre-fill only; never auto-approved). Derives Patient and Prescriber from the verified prescription and atomically writes Rule 65 / Schedule H1 / Schedule X register records inside the sale ACID transaction.
