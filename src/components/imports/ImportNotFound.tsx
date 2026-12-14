import { Link } from 'react-router-dom';
import { Card } from '../common/Card';

export function ImportNotFound() {
  return (
    <Card>
      <p className="text-sm text-neutral-700">There’s no import at this address.</p>
      <Link to="/imports" className="mt-2 inline-block text-sm font-medium text-siue-red hover:underline">See all imports</Link>
    </Card>
  );
}
