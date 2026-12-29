import type { Profile } from "@/domain/types";

const DIETS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Vegetarian with egg" },
  { value: "nonveg", label: "Everything" },
];
const ALLERGENS = [
  { value: "gluten", label: "Gluten" },
  { value: "dairy", label: "Dairy" },
  { value: "peanut", label: "Peanut" },
  { value: "tree_nut", label: "Tree nuts" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
];
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

// The food and delivery fields, the same at signup and in settings.
export function ProfileFields({ profile }: { profile?: Profile }) {
  return (
    <>
      <div>
        <label htmlFor="diet" className="label">What do you eat?</label>
        <select id="diet" name="diet" defaultValue={profile?.diet ?? "veg"} className="field">
          {DIETS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
      </div>
      <fieldset>
        <legend className="label">Allergies</legend>
        <p className="mb-2 text-sm text-soft">Dishes with these can never be added to your cart.</p>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <label key={a.value} className="flex min-h-11 cursor-pointer items-center gap-2 press rounded-full border border-line bg-card px-3.5 text-[0.9375rem] has-checked:border-fire has-checked:bg-fire-tint has-checked:font-semibold has-checked:text-fire-strong">
              <input type="checkbox" name="allergens" value={a.value} defaultChecked={profile?.allergens.includes(a.value)} />
              {a.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="city" className="label">City</label>
          <select id="city" name="city" defaultValue={profile?.city ?? "Bengaluru"} className="field">
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="default_budget" className="label">Usual budget (₹)</label>
          {/* Scrolling over a focused number field changes its number, so scrolling lets go of the field first. */}
          <input id="default_budget" name="default_budget" onWheel={(e) => e.currentTarget.blur()} type="number" inputMode="numeric" min={1} step={1} required defaultValue={profile?.default_budget ?? 500} className="field" />
        </div>
      </div>
      <div>
        <label htmlFor="address_line" className="label">Delivery address</label>
        <input id="address_line" name="address_line" autoComplete="street-address" defaultValue={profile?.address_line} placeholder="Flat, street, area" className="field" />
      </div>
    </>
  );
}

export function profileFrom(form: FormData) {
  return {
    diet: form.get("diet"),
    allergens: form.getAll("allergens"),
    city: form.get("city"),
    address_line: form.get("address_line"),
    default_budget: Number(form.get("default_budget")),
  };
}
