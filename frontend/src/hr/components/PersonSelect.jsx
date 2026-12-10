import usePeople, { personLabel } from '../usePeople.js';
import { inputClass } from './HrUi.jsx';

// Pick one working person. `value` is the person id as the Employees list gives it (a login's id, or the HR
// record's id for staff without a login); the server turns it into the HR record.
export default function PersonSelect({ value, onChange, placeholder = 'Choose a person', required = false, filter, id }) {
  const { people, loaded } = usePeople();
  const list = filter ? people.filter(filter) : people;
  return (
    <select id={id} className={inputClass} value={value || ''} required={required} onChange={(event) => onChange(event.target.value, list.find((p) => p.id === event.target.value) || null)}>
      <option value="">{loaded ? placeholder : 'Loading people...'}</option>
      {list.map((person) => <option key={person.id} value={person.id}>{personLabel(person)}</option>)}
    </select>
  );
}
