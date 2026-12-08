import {screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {it,expect} from 'vitest';
import {renderizarApp,sesionDe,simularApi} from './utilidades';

it('muestra la respuesta del servicio para el producto solicitado por el vendedor',async () => {
  const llamadas=simularApi({'POST /asistente/preguntas':{respuesta:'Quedan 23 martillos.'}});
  renderizarApp('/asistente',sesionDe('VENDEDOR'));
  const usuario=userEvent.setup();
  await usuario.type(screen.getByLabelText(/Producto o SKU/),'HMA-001');
  await usuario.type(screen.getByLabelText('Tu pregunta'),'¿Cuántos quedan?');
  await usuario.click(screen.getByRole('button',{name:'Preguntar'}));
  expect(await screen.findByText('Quedan 23 martillos.')).toBeInTheDocument();
  expect(llamadas.de('POST /asistente/preguntas')[0].cuerpo).toEqual({producto:'HMA-001',pregunta:'¿Cuántos quedan?'});
});
